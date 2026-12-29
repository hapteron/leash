// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {ERC2771Context} from "@openzeppelin/contracts/metatx/ERC2771Context.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {Multicall} from "@openzeppelin/contracts/utils/Multicall.sol";
import {Context} from "@openzeppelin/contracts/utils/Context.sol";
import {HashChains} from "./HashChains.sol";
import {IERC3009} from "./IERC3009.sol";
import {FundsState, newFundsState} from "./FundsState.sol";
import {NodeState, newNodeState} from "./NodeState.sol";
import {Signers} from "./Signers.sol";

/// @title LEASH
/// @notice A payment vault for AI agents. The owner holds the root of a tree, with an authority that withstands a
/// quantum computer. Every agent is a node: it spends within its own cap and the caps of all nodes above it, may
/// add nodes below itself, and can be stopped with one secret.
///
/// All budgets follow from one rule: a child counts against its parent for `max(floor, used)`. The floor is the part
/// of the parent's budget that the child is guaranteed. The caps of the children may add up to more than their parent has.
///
/// Every node is one account: an ordinary wallet, a contract account, or a post-quantum key made by `Signers`. It calls the
/// vault itself, or it signs a request that anybody may send through the forwarder.
///
/// @dev Implements `Tree.step` of lean/Leash/Spec.lean, function by function. The theorems named in the comments are about
/// that specification; test/Conformance.t.sol checks this contract against it. A payment is computed in a shorter way than in the
/// specification, with the same result: lean/Leash/OneWalk.lean.
contract Leash is IERC1271, ERC2771Context, Multicall, ReentrancyGuardTransient {
    using SafeCast for uint256;
    using SafeERC20 for IERC20;

    struct Settings {
        IERC20 token; //              the only token that budgets are counted in
        address emergencyAddress; //  where `emergencyWithdraw` sends the money
        uint32 period; //             seconds per epoch; 86400 means UTC days
        uint32 maxTerm; //            how many seconds a reservation may last; with 0, nothing can be reserved
        uint8 maxDepth;
        bool pqOnly; //               refuse nodes whose authority a quantum computer could forge
        uint80 cap; //                the root's cap per epoch
        uint32 expiry; //             from then on, all nodes are inactive unless the owner sets a later time, at most in 2106
        bytes32 stopHash; //          `_hashOf(STOP, secret)` of the secret that stops the root
        bytes32 emergencyHash; //     `_hashOf(EMERGENCY, secret)` of the emergency secret
    }

    struct Status {
        uint32 parent;
        uint8 depth;
        bool stopped;
        bool restricted;
        bool classical;
        uint32 expiry;
        uint32 epoch; // the one that `used` belongs to
        uint80 used; //  what counted against its cap in that epoch
    }

    struct Limits {
        uint80 cap;
        uint80 floor;
        uint80 childFloors; // the sum of the floors of its children, without those that were stopped
    }

    /// @notice What `node` returns.
    struct Node {
        Status status;
        Limits limits;
        address authority; // the account that acts for it
        bytes32 stopHash; // hash of the secret that stops it
    }

    /// @dev How a node is stored. A payment needs only the first slot of each node on the way up, and in the first payment of an
    /// epoch also the second.
    struct Stored {
        NodeState state;
        Limits limits;
        address authority;
        uint8 depth;
        bool classical;
        bytes32 stopHash;
    }

    enum Kind {
        None,
        OneTime,
        Stream
    }

    /// @notice Money set aside for one payee, who collects it later.
    struct Reservation {
        uint32 node;
        uint32 epoch;
        uint40 expiry;
        Kind kind;
        uint8 treeHeight;
        uint16 chainLength;
        uint32 claimed; // units of a stream that were already paid out
        uint80 left;
        address payee;
        uint80 price; // per unit of a stream
        bytes32 commitment; // Merkle root of a stream, or `_hashOf(PAYMENT, secret)` for a one-time payment
    }

    struct Funds {
        uint112 free; //  money that is not reserved
        uint112 total; // the money of `epoch`: the free money and what was already spent or reserved in it
        uint32 epoch;
    }

    bytes32 private constant TRANSFER_TYPE = keccak256(
        "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );

    // What a secret is for, see `_hashOf`.
    bytes32 private constant STOP = "stop";
    bytes32 private constant EMERGENCY = "emergency";
    bytes32 private constant PAYMENT = "payment";

    Signers public immutable signers;
    IERC20 public immutable token;
    address public immutable emergencyAddress;
    uint256 public immutable period;
    uint256 public immutable maxTerm;
    uint256 public immutable maxDepth;
    bool public immutable pqOnly;
    bytes32 public immutable emergencyHash;
    /// @notice Whether there are one-time payments: only if the token had the views of EIP-3009 when the vault was made. It also has to
    /// accept signatures of contracts, which the vault cannot find out. If it does not, nobody can collect, and the money comes back
    /// after the expiry.
    bool public immutable oneTimePayments;
    uint256 private immutable _chainId = block.chainid; // stays, so that secrets still work if the chain ever changes its id

    FundsState private _funds;
    uint112 public reserved; // the sum of `left` over all reservations
    uint32 public size;
    mapping(uint256 node => Stored) private _nodes;
    mapping(uint256 node => mapping(address payee => bool)) public allowed;
    mapping(bytes32 id => Reservation) private _reservations;

    event Skipped(uint256 indexed index, bytes4 err);
    event NodeAdded(uint256 indexed node, uint256 indexed parent, uint256 cap, uint256 floor, uint256 expiry);
    event LimitsSet(uint256 indexed node, uint256 cap, uint256 floor, uint256 expiry);
    event AuthoritySet(uint256 indexed node, address indexed authority, bool classical);
    event StopHashSet(uint256 indexed node, bytes32 stopHash);
    event PayeesRestricted(uint256 indexed node, bool on);
    event PayeeAllowed(uint256 indexed node, address indexed payee, bool ok);
    event NodeStopped(uint256 indexed node, bool bySecret);
    event Paid(uint256 indexed node, address indexed payee, uint256 amount);
    event Reserved(bytes32 indexed id, uint256 indexed node, address indexed payee, uint256 amount, uint256 expiry, Kind kind);
    event Claimed(bytes32 indexed id, address indexed payee, uint256 amount);
    event Released(bytes32 indexed id, uint256 indexed node, uint256 amount);
    event DepositRecorded(uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);
    event OtherTokenWithdrawn(address indexed otherToken, address indexed to, uint256 amount);
    event EmergencyWithdrawal(uint256 amount);

    error BadSettings();
    error BadSecret();
    error BadLink();
    error TooLittleGas();
    error OtherAuthority(uint256 node); // the caller does not act for this node
    error NoSuchNode(uint256 node);
    error NoSuchReservation(bytes32 id);
    error AlreadyReserved(bytes32 id);
    error NotAbove(uint256 by, uint256 node);
    error NotActive(uint256 node); //         this one was stopped or has expired. It can be above the one that the call names
    error PayeeNotAllowed(uint256 node, address payee);
    error OverCap(uint256 node);
    error NotEnoughFunds();
    error BadLimits(); //                     needs floor <= cap, and floor == cap at the root; or a stream has too many units
    error ChildFloorsTooHigh(uint256 node); // the floors of its children would add up to more than its own
    error TooDeep();
    error PostQuantumOnly();
    error NothingToDo();
    error TooEarly(uint256 expiry);
    error TooLong(); //                       a reservation may not last longer than `maxTerm`
    error AlreadyExpired(); //                a reservation has to expire later than now
    error OtherNumber(uint256 next); //       the new node would get this number
    error NoOneTimePayments(); //             see `oneTimePayments`

    constructor(Settings memory s, address authority, Signers signers_, address forwarder) ERC2771Context(forwarder) {
        if (address(s.token).code.length == 0 || s.period < 60 || s.maxDepth > 32) revert BadSettings();
        // With any of these, the emergency withdrawal would lose the money or never work. Hashes for the two purposes are never the
        // same, so if they are, one of them was made for the wrong one.
        if (s.emergencyAddress == address(0) || s.emergencyAddress == address(s.token)) revert BadSettings();
        if (s.emergencyHash == 0 || s.emergencyHash == s.stopHash) revert BadSettings();
        if (!signers_.isPostQuantum(authority)) revert PostQuantumOnly();
        signers = signers_;
        token = s.token;
        emergencyAddress = s.emergencyAddress;
        period = s.period;
        maxTerm = s.maxTerm;
        maxDepth = s.maxDepth;
        pqOnly = s.pqOnly;
        emergencyHash = s.emergencyHash;
        // A token without these views may answer anything, or use up all gas that it gets, as wrapped ether does.
        (bool ok, bytes memory used) =
            address(s.token).staticcall{gas: 100_000}(abi.encodeCall(IERC3009.authorizationState, (address(this), 0)));
        (bool ok2, bytes memory domain) = address(s.token).staticcall{gas: 100_000}(abi.encodeCall(IERC3009.DOMAIN_SEPARATOR, ()));
        oneTimePayments = ok && ok2 && used.length == 32 && domain.length == 32 && bytes32(used) == 0 && bytes32(domain) != 0;
        size = 1;
        Stored storage root = _nodes[0];
        root.state = newNodeState(0, s.expiry).withLeft(s.cap, 0, 0);
        root.limits = Limits(s.cap, s.cap, 0);
        root.authority = authority;
        root.stopHash = s.stopHash;
        emit NodeAdded(0, 0, s.cap, s.cap, s.expiry);
        emit AuthoritySet(0, authority, false);
    }

    // ------------------------------------------------------------------ what a node can do

    /// @dev The caller is whoever sent the transaction. If it came through the forwarder, it is whoever signed the request.
    modifier onlyAuthority(uint256 by) {
        _requireAuthority(by);
        _;
    }

    /// @dev A node that does not exist has the authority 0, for which nobody can act.
    function _requireAuthority(uint256 by) private view {
        address sender = _msgSender();
        if (sender == address(0) || sender != _nodes[by].authority) {
            if (!_nodes[by].state.exists()) revert NoSuchNode(by);
            revert OtherAuthority(by);
        }
    }

    /// @notice Like `multicall`, but a call that fails is skipped. One signature can so cover independent calls for many
    /// nodes of one authority. Calls that need each other belong into `multicall`. Whoever shares a budget with the signer, or
    /// can change it, can decide which calls still find enough of it. If all calls fail, all of it reverts. So inside another
    /// list, a list whose calls may all fail needs one more that always works, such as `recordDeposit`.
    /// @param gasEach How much gas each call may use. If there is less, all of it reverts. Otherwise a wallet that looks for
    /// the smallest amount of gas would find one at which every call is skipped. Choose far more than a call needs: what is not
    /// used costs nothing, and with a number that is just enough, whoever sends the request decides what is skipped.
    function tryMulticall(uint256 gasEach, bytes[] calldata data) external nonReentrantView {
        // The forwarder adds the account that signed at the end of the calldata. Every call in the list has to end with it too.
        bytes memory context = isTrustedForwarder(msg.sender) ? msg.data[msg.data.length - _contextSuffixLength():] : bytes("");
        bool any;
        for (uint256 i; i < data.length; ++i) {
            bytes memory input = bytes.concat(data[i], context); // before the gas is checked, because it costs gas
            // A call gets at most 63/64 of what is left here (EIP-150). The 1,000 are more than what the call itself costs.
            uint256 gas = gasleft();
            if (gas - gas / 64 < gasEach + 1000) revert TooLittleGas();
            bool done;
            bytes4 err;
            // Solidity would copy the whole reason of a failure, and a foreign token can fail with a very long one.
            assembly ("memory-safe") {
                mstore(0x00, 0)
                done := delegatecall(gasEach, address(), add(input, 0x20), mload(input), 0x00, 0x04)
                err := mload(0x00)
            }
            if (done) any = true;
            else emit Skipped(i, err);
        }
        if (!any) revert NothingToDo();
    }

    function pay(uint32 by, address payee, uint80 amount) external nonReentrant onlyAuthority(by) {
        _spend(by, payee, amount);
        emit Paid(by, payee, amount);
        token.safeTransfer(payee, amount);
    }

    function reserveOneTimePayment(uint32 by, bytes32 salt, address payee, uint80 amount, uint40 expiry, bytes32 secretHash)
        external
        nonReentrantView
        onlyAuthority(by)
    {
        bytes32 id = reservationId(by, salt);
        // Without EIP-3009, a one-time payment could be neither collected nor released.
        if (!oneTimePayments) revert NoOneTimePayments();
        _reserve(id, Reservation(by, epoch(), expiry, Kind.OneTime, 0, 0, 0, amount, payee, 0, secretHash));
    }

    function reserveStream(
        uint32 by,
        bytes32 salt,
        address payee,
        uint80 price,
        uint40 expiry,
        uint16 chainLength,
        uint8 treeHeight,
        bytes32 root
    ) external nonReentrantView onlyAuthority(by) {
        if (treeHeight > 31) revert BadLimits();
        uint256 units = uint256(chainLength) << treeHeight;
        if (units > type(uint32).max) revert BadLimits();
        uint80 amount = (units * price).toUint80();
        _reserve(
            reservationId(by, salt),
            Reservation(by, epoch(), expiry, Kind.Stream, treeHeight, chainLength, 0, amount, payee, price, root)
        );
    }

    /// @param next The number that the new node has to get, which is `size`. If another node was added first, it reverts. 0 means
    /// any number. Whoever signs this together with calls that name the new node needs it: they would change another node.
    /// @param stopHash `_stopHashOf(p, secret)` of the secret that stops the new node.
    function addNode(
        uint32 by,
        uint32 p,
        uint32 next,
        uint80 cap,
        uint80 floor,
        uint32 expiry,
        address authority,
        bytes32 stopHash
    ) external nonReentrantView onlyAuthority(by) {
        _requireAbove(by, p);
        _requireActive(p); // then `by`, which is on the path, is active too
        Limits memory above = _nodes[p].limits;
        uint256 childFloors = uint256(above.childFloors) + floor;
        if (floor > cap) revert BadLimits();
        if (childFloors > above.floor) revert ChildFloorsTooHigh(p);
        uint8 depth = _nodes[p].depth + 1;
        if (depth > maxDepth) revert TooDeep();
        uint32 v = size++;
        if (next != 0 && next != v) revert OtherNumber(v);
        bool classical = _classical(authority);
        uint256 e = epoch();
        _nodes[v] = Stored({
            state: newNodeState(p, expiry).withLeft(cap, floor, e),
            limits: Limits(cap, floor, 0),
            authority: authority,
            depth: depth,
            classical: classical,
            stopHash: stopHash
        });
        if (floor != 0) {
            _charge(p, floor, e);
            _setChildFloors(p, childFloors, e);
        }
        emit NodeAdded(v, p, cap, floor, expiry);
        emit AuthoritySet(v, authority, classical);
    }

    function setLimits(uint32 by, uint32 v, uint80 cap, uint80 floor, uint32 expiry) external nonReentrantView onlyAuthority(by) {
        _requireMayChange(by, v);
        _requireNotStopped(v);
        NodeState s = _nodes[v].state;
        Limits memory old = _nodes[v].limits;
        if (floor > cap || (v == 0 && floor != cap)) revert BadLimits();
        if (floor < old.childFloors) revert ChildFloorsTooHigh(v);
        Limits memory l = Limits(cap, floor, old.childFloors);
        _nodes[v].limits = l;
        _nodes[v].state = _withUsed(v, s.withExpiry(expiry), l, _usedOf(v, s, old), s.epoch());
        emit LimitsSet(v, cap, floor, expiry);
        if (v == 0 || floor == old.floor) return; // only the floor concerns the node above (`setLimits_same_floor`)
        uint256 p = s.parent();
        Limits memory above = _nodes[p].limits;
        uint256 childFloors = uint256(above.childFloors) - old.floor + floor;
        if (childFloors > above.floor) revert ChildFloorsTooHigh(p);
        uint256 e = epoch();
        uint256 used = _usedIn(v, s, old, e);
        uint256 was = Math.max(old.floor, used);
        uint256 next = Math.max(floor, used);
        if (next > was) _charge(p, next - was, e);
        else _refund(p, was - next, e);
        _setChildFloors(p, childFloors, e);
    }

    function setAuthority(uint32 by, uint32 v, address authority) external nonReentrantView onlyAuthority(by) {
        _requireMayChange(by, v);
        bool classical = _classical(authority);
        if (classical && v == 0) revert PostQuantumOnly();
        _nodes[v].authority = authority;
        _nodes[v].classical = classical;
        emit AuthoritySet(v, authority, classical);
    }

    /// @param stopHash `_stopHashOf(p, secret)`, where `p` is the parent of `v`. For the root, `_hashOf(STOP, secret)`.
    function setStopHash(uint32 by, uint32 v, bytes32 stopHash) external nonReentrantView onlyAuthority(by) {
        _requireMayChange(by, v);
        _nodes[v].stopHash = stopHash;
        emit StopHashSet(v, stopHash);
    }

    function restrictPayees(uint32 by, uint32 v, bool on) external nonReentrantView onlyAuthority(by) {
        _requireMayChange(by, v);
        _nodes[v].state = _nodes[v].state.withRestricted(on);
        emit PayeesRestricted(v, on);
    }

    function allowPayee(uint32 by, uint32 v, address payee, bool ok) external nonReentrantView onlyAuthority(by) {
        _requireMayChange(by, v);
        allowed[v][payee] = ok;
        emit PayeeAllowed(v, payee, ok);
    }

    function stopNode(uint32 by, uint32 v) external nonReentrantView onlyAuthority(by) {
        _requireAbove(by, v);
        _requireMayAct(by);
        _stopNode(v, false);
    }

    /// @param amount `type(uint112).max` means all free money, also if that is nothing. Any other amount is refused if less is free,
    /// and an agent that pays first can cause that. What it reserves first is not free either, so stop it in the same request.
    function withdraw(address to, uint112 amount) external nonReentrant onlyAuthority(0) {
        uint256 a = amount == type(uint112).max ? _allFree() : amount;
        _withdraw(to, a);
        emit Withdrawn(to, a);
    }

    /// @notice For other ERC-20 tokens that somebody sent to the vault.
    /// @dev A token can have a second address. So it is not enough to compare addresses: the vault's own money has to stay.
    function withdrawOtherToken(IERC20 other, address to, uint256 amount) external nonReentrant onlyAuthority(0) {
        uint256 before = token.balanceOf(address(this));
        emit OtherTokenWithdrawn(address(other), to, amount);
        other.safeTransfer(to, amount);
        if (token.balanceOf(address(this)) < before) revert NotEnoughFunds();
    }

    /// @notice The id of a reservation of node `by`. The node chooses `salt`, once for each reservation.
    function reservationId(uint256 by, bytes32 salt) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), by, salt));
    }

    // ------------------------------------------------------------------ open to anyone

    /// @notice Count tokens that were sent to the vault with a plain transfer. Anyone may call it.
    /// @dev If the token called the receiver of a one-time payment before it moves the money, the receiver could release the
    /// payment and count its money here while it leaves. So a token must not call anybody during a transfer.
    function recordDeposit() external nonReentrantView returns (uint256 amount) {
        FundsState f = _funds;
        // A one-time payment that was collected but not released yet still counts as reserved. So this may count too
        // little, but never too much.
        amount = Math.saturatingSub(token.balanceOf(address(this)), f.free() + reserved);
        if (amount == 0) return 0;
        uint256 e = epoch();
        _funds = newFundsState(f.free() + amount, f.spentIn(e), e);
        emit DepositRecorded(amount);
    }

    /// @notice Stop a node with its secret. Needs no signature. It also works if the node has expired, or if the node or one above it
    /// was stopped before.
    function stopWithSecret(uint256 v, bytes32 secret) external nonReentrantView {
        NodeState s = _nodes[v].state;
        if (!s.exists()) revert NoSuchNode(v);
        if ((v == 0 ? _hashOf(STOP, secret) : _stopHashOf(s.parent(), secret)) != _nodes[v].stopHash) revert BadSecret();
        _stopNode(v, true);
    }

    /// @notice Send all free money to the emergency address. Needs no signature, so it works when the root's keys are lost
    /// and when the chain's signature checks are switched off. Reservations stay as they are. Afterwards everybody knows the
    /// secret, and can send later deposits to the same address. So nobody should pay into the vault any more.
    function emergencyWithdraw(bytes32 secret) external nonReentrant {
        if (_hashOf(EMERGENCY, secret) != emergencyHash) revert BadSecret();
        uint256 amount = _allFree();
        _withdraw(emergencyAddress, amount);
        emit EmergencyWithdrawal(amount);
    }

    /// @notice Claim a stream up to link `link` of chain `chain`. The money goes to the payee, whoever calls. For many of them there is
    /// `tryMulticall`: somebody else may have sent one of the claims before.
    function claim(bytes32 id, uint256 chain, uint256 link, bytes32 value, bytes32[] calldata path)
        external
        nonReentrant
        returns (uint256 amount)
    {
        Reservation storage stored = _reservations[id];
        Reservation memory r = stored;
        if (r.kind != Kind.Stream) revert NoSuchReservation(id);
        if (chain >> r.treeHeight != 0 || link == 0 || link > r.chainLength || path.length != r.treeHeight) {
            revert BadLink();
        }
        if (HashChains.rootOf(id, chain, link, value, path) != r.commitment) revert BadLink();
        uint256 units = chain * r.chainLength + link;
        if (units <= r.claimed || r.left == 0) revert NothingToDo();
        amount = (units - r.claimed) * r.price;
        stored.claimed = units.toUint32();
        stored.left = (r.left - amount).toUint80();
        reserved -= amount.toUint112();
        emit Claimed(id, r.payee, amount);
        token.safeTransfer(r.payee, amount);
    }

    /// @notice Release a reservation that is finished: a one-time payment that was collected, a reservation that has expired, or
    /// one that its payee gives back. What is left of it returns to the budget it came from. For many of them there is
    /// `tryMulticall`: somebody else may have released one of them before.
    function release(bytes32 id) external nonReentrantView {
        Reservation storage r = _reservations[id];
        uint80 left = r.left;
        if (left == 0) revert NothingToDo();
        // The token knows whether a one-time payment was collected. If it was, the money has already left the vault.
        bool collected = r.kind == Kind.OneTime && IERC3009(address(token)).authorizationState(address(this), id);
        if (!collected && block.timestamp < r.expiry && _msgSender() != r.payee) revert TooEarly(r.expiry);
        r.left = 0;
        reserved -= left;
        if (collected) {
            emit Claimed(id, r.payee, left);
            return;
        }
        uint256 v = r.node;
        uint256 e = epoch();
        FundsState f = _funds;
        uint256 spent = f.spentIn(e);
        if (r.epoch == e) {
            _refund(v, left, e);
            spent -= left;
        }
        _funds = newFundsState(f.free() + left, spent, e);
        emit Released(id, v, left);
    }

    // ------------------------------------------------------------------ one-time payments (x402)

    /// @notice ERC-1271. The vault confirms only one thing: the EIP-3009 transfer of a one-time payment that is reserved, to
    /// anyone who knows its secret.
    /// @param signature Three words: "LEASH", the id of the reservation, the secret. x402 verifiers may take 64 or 65 bytes
    /// for an ECDSA signature, so it is deliberately longer than that.
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        if (signature.length != 96) return 0xffffffff;
        (bytes32 tag, bytes32 id, bytes32 secret) = abi.decode(signature, (bytes32, bytes32, bytes32));
        Reservation memory r = _reservations[id];
        bool good = tag == "LEASH" && r.kind == Kind.OneTime && r.left != 0 && _hashOf(PAYMENT, secret) == r.commitment
            && hash == _digest(id, r);
        return good ? IERC1271.isValidSignature.selector : bytes4(0xffffffff);
    }

    /// @notice The hash that the token asks the vault about when the one-time payment `id` is collected.
    function oneTimePaymentDigest(bytes32 id) external view returns (bytes32) {
        return _digest(id, _reservations[id]);
    }

    function _digest(bytes32 id, Reservation memory r) private view returns (bytes32) {
        return MessageHashUtils.toTypedDataHash(
            IERC3009(address(token)).DOMAIN_SEPARATOR(),
            keccak256(abi.encode(TRANSFER_TYPE, address(this), r.payee, uint256(r.left), uint256(0), uint256(r.expiry), id))
        );
    }

    /// @dev The hash of a secret says what the secret is for, so that a hash that somebody copied from elsewhere does not fit.
    function _hashOf(bytes32 purpose, bytes32 secret) private pure returns (bytes32) {
        return keccak256(abi.encode(purpose, secret));
    }

    /// @dev For the secret that stops a child of `p`. Only `p` and the nodes above it can choose this hash, and all of them can stop the
    /// child anyway (`copied_hash_gives_no_power`). The hash for the root cannot contain the address of the vault, because the
    /// address depends on all settings.
    function _stopHashOf(uint256 p, bytes32 secret) private view returns (bytes32) {
        return keccak256(abi.encode(STOP, _chainId, address(this), p, secret));
    }

    // ------------------------------------------------------------------ views

    /// @dev Fits: a period has at least 60 seconds, so 32 bits last for 8,000 years.
    function epoch() public view returns (uint32) {
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint32(block.timestamp / period);
    }

    function funds() external view returns (Funds memory) {
        FundsState f = _funds;
        uint256 e = f.epoch();
        // forge-lint: disable-next-line(unsafe-typecast) - all three were checked when they were stored
        return Funds(uint112(f.free()), uint112(f.free() + f.spentIn(e)), uint32(e));
    }

    function node(uint256 v) external view returns (Node memory n) {
        NodeState s = _nodes[v].state;
        n.limits = _nodes[v].limits;
        n.authority = _nodes[v].authority;
        n.stopHash = _nodes[v].stopHash;
        // forge-lint: disable-start(unsafe-typecast) - every field has as many bits as the number that is stored
        n.status = Status({
            parent: uint32(s.parent()),
            depth: _nodes[v].depth,
            stopped: s.stopped(),
            restricted: s.restricted(),
            classical: _nodes[v].classical,
            expiry: uint32(s.expiry()),
            epoch: uint32(s.epoch()),
            used: uint80(_usedOf(v, s, n.limits))
        });
        // forge-lint: disable-end(unsafe-typecast)
    }

    function reservation(bytes32 id) external view returns (Reservation memory) {
        return _reservations[id];
    }

    /// @notice The most `v` can spend right now. A payment to an allowed payee is accepted exactly when it is
    /// not zero and fits in here (`pay_iff`).
    function available(uint256 v) external view returns (uint256 amount) {
        uint256 e = epoch();
        FundsState f = _funds;
        amount = f.free();
        uint256 covered; // by the floors on the way up; the nodes above are not charged for that much
        while (true) {
            NodeState s = _nodes[v].state;
            if (s.stopped() || block.timestamp >= s.expiry()) return 0; // a node that does not exist has expired at time 0
            s = _inEpoch(v, s, e);
            if (v == 0) {
                // At the root, the second number is what was used, and the money limits it too.
                uint256 left = Math.min(s.capLeft(), Math.saturatingSub(f.free() + f.spentIn(e), s.floorLeft()));
                return Math.min(amount, covered + left);
            }
            amount = Math.min(amount, covered + s.capLeft());
            // If nothing is left of the cap, the second number is something else. Then `amount` is already at most `covered`, and a
            // larger `covered` changes nothing any more (`spendableLeft_eq`).
            covered += s.floorLeft();
            v = s.parent();
        }
    }

    // ------------------------------------------------------------------ the mechanism

    /// @dev `Node.usedOf`: what counts against the cap of `v` in the epoch of `s`, computed from what is left. At the root, the second
    /// number is what was used.
    function _usedOf(uint256 v, NodeState s, Limits memory l) private pure returns (uint256) {
        if (v == 0) return s.floorLeft();
        return s.capLeft() == 0 ? l.cap + s.floorLeft() : l.cap - s.capLeft();
    }

    /// @dev `Node.sync`: a new epoch starts with the floors of the children already counted.
    function _usedIn(uint256 v, NodeState s, Limits memory l, uint256 e) private pure returns (uint256) {
        return s.isIn(e) ? _usedOf(v, s, l) : l.childFloors;
    }

    /// @dev `Node.left`: the same node after `used` was used in epoch `e`. If the cap was lowered below what was used, nothing is left
    /// of it, and the second number is the excess.
    function _withUsed(uint256 v, NodeState s, Limits memory l, uint256 used, uint256 e) private pure returns (NodeState) {
        uint256 left = Math.saturatingSub(l.cap, used);
        if (v == 0) return s.withLeft(left, used, e);
        return s.withLeft(left, left == 0 ? used - l.cap : Math.saturatingSub(l.floor, used), e);
    }

    /// @dev `Node.sync` for a payment. It reads the limits only in the first payment of an epoch.
    function _inEpoch(uint256 v, NodeState s, uint256 e) private view returns (NodeState) {
        if (s.isIn(e)) return s;
        Limits memory l = _nodes[v].limits;
        return _withUsed(v, s, l, l.childFloors, e);
    }

    /// @dev One step of `charge`: take `a` from what is left of `v`. What the floor did not cover is returned, and counts for the node
    /// above (`Left.take`). At the root, `limit` is the money of this epoch, which the root cannot exceed.
    function _take(uint256 v, NodeState s, uint256 a, uint256 limit, uint256 e) private returns (uint256) {
        s = _inEpoch(v, s, e);
        if (a > s.capLeft()) revert OverCap(v);
        if (v == 0) {
            if (s.floorLeft() + a > limit) revert NotEnoughFunds();
            _nodes[0].state = s.takeAtRoot(a);
            return 0;
        }
        uint256 covered = Math.min(a, s.floorLeft());
        _nodes[v].state = s.take(a, covered);
        return a - covered;
    }

    /// @dev `charge`: add `a` to `v`. The parent is charged only for what the floor did not already cover, so
    /// the walk to the root ends early inside a floor.
    function _charge(uint256 v, uint256 a, uint256 e) private {
        while (a != 0) {
            NodeState s = _nodes[v].state;
            a = _take(v, s, a, v == 0 ? _fundsAt(e) : 0, e);
            v = s.parent();
        }
    }

    /// @dev `refund`: the reverse of `_charge`. The counters fit together afterwards, also if limits changed meanwhile
    /// (`refund_consistent`). It cannot fail.
    function _refund(uint256 v, uint256 a, uint256 e) private {
        while (a != 0) {
            NodeState s = _nodes[v].state;
            Limits memory l = _nodes[v].limits;
            uint256 used = _usedIn(v, s, l, e);
            uint256 next = Math.saturatingSub(used, a);
            _nodes[v].state = _withUsed(v, s, l, next, e);
            if (v == 0) return;
            a = Math.max(l.floor, used) - Math.max(l.floor, next);
            v = s.parent();
        }
    }

    /// @dev `replaceChildFloor`: the floors of the children of `p` now add up to `sum`. The counter is first brought into this epoch
    /// with the old sum. So after a stop, others can spend the floor only from the next epoch on.
    function _setChildFloors(uint256 p, uint256 sum, uint256 e) private {
        _nodes[p].state = _inEpoch(p, _nodes[p].state, e);
        _nodes[p].limits.childFloors = sum.toUint80();
    }

    /// @dev `fundsAt`: the money of this epoch, which is the free money and what was already spent or reserved in it. It limits
    /// the root's budget. Otherwise a node could have a floor that is not covered by money any more.
    function _fundsAt(uint256 e) private view returns (uint256) {
        FundsState f = _funds;
        return f.free() + f.spentIn(e);
    }

    /// @dev `v` and all nodes above it. The error names the one that is not active, as in `_spend`.
    function _requireActive(uint256 v) private view {
        while (true) {
            NodeState s = _nodes[v].state;
            if (s.stopped() || block.timestamp >= s.expiry()) revert NotActive(v);
            if (v == 0) return;
            v = s.parent();
        }
    }

    function _requireNotStopped(uint256 v) private view {
        while (true) {
            NodeState s = _nodes[v].state;
            if (s.stopped()) revert NotActive(v);
            if (v == 0) return;
            v = s.parent();
        }
    }

    /// @dev `by` is `v` or an ancestor of `v`.
    function _requireAbove(uint256 by, uint256 v) private view {
        if (!_nodes[v].state.exists()) revert NoSuchNode(v);
        if (by == 0) return; // the root is above every node
        for (uint256 u = v; u != by; u = _nodes[u].state.parent()) {
            if (u == 0) revert NotAbove(by, v);
        }
    }

    /// @dev The root may always act, also after it has expired or was stopped.
    function _requireMayAct(uint256 by) private view {
        if (by != 0) _requireActive(by);
    }

    /// @dev Only a node above may change the settings of a node. The root may also change its own (`step_limits`).
    function _requireMayChange(uint256 by, uint256 v) private view {
        _requireAbove(by, v);
        if (by == v && v != 0) revert NotAbove(by, v);
        _requireMayAct(by);
    }

    // ------------------------------------------------------------------ actions

    /// @dev Take `a` out of the free money and out of the budgets of `v` and all nodes above it. One walk checks every node on the way
    /// up and charges it, as long as something is left to charge. That is the same as to check the whole way first (`spendOnce_eq`).
    function _spend(uint256 v, address payee, uint256 a) private {
        uint256 e = epoch();
        FundsState f = _funds;
        uint256 free = f.free();
        uint256 spent = f.spentIn(e);
        if (a == 0) revert NothingToDo();
        if (a > free) revert NotEnoughFunds();
        _funds = newFundsState(free - a, spent + a, e);
        while (true) {
            NodeState s = _nodes[v].state;
            if (s.stopped() || block.timestamp >= s.expiry()) revert NotActive(v);
            if (s.restricted() && !allowed[v][payee]) revert PayeeNotAllowed(v, payee);
            if (a != 0) a = _take(v, s, a, free + spent, e);
            if (v == 0) return;
            v = s.parent();
        }
    }

    function _reserve(bytes32 id, Reservation memory r) private {
        if (_reservations[id].kind != Kind.None) revert AlreadyReserved(id);
        // Otherwise nobody could collect a one-time payment, and anybody could release a stream before its payee has claimed it.
        if (r.expiry <= block.timestamp) revert AlreadyExpired();
        // Otherwise somebody with a stolen key could lock money for thousands of years.
        if (r.expiry > block.timestamp + maxTerm) revert TooLong();
        _spend(r.node, r.payee, r.left);
        _reservations[id] = r;
        reserved += r.left;
        emit Reserved(id, r.node, r.payee, r.left, r.expiry, r.kind);
    }

    /// @dev Whether a quantum computer could one day sign for this authority.
    function _classical(address authority) private view returns (bool classical) {
        classical = !signers.isPostQuantum(authority);
        if (classical && pqOnly) revert PostQuantumOnly();
    }

    /// @dev Final: nothing ever clears the flag (`stop_is_final`). To stop a node again changes nothing. If that was refused, a node
    /// could stop itself first, and a list of calls that stops it and others would fail as a whole.
    function _stopNode(uint256 v, bool bySecret) private {
        NodeState s = _nodes[v].state;
        if (s.stopped()) return;
        uint256 floor = _nodes[v].limits.floor;
        if (v != 0 && floor != 0) {
            uint256 p = s.parent();
            _setChildFloors(p, _nodes[p].limits.childFloors - floor, epoch());
        }
        _nodes[v].state = s.withStopped();
        emit NodeStopped(v, bySecret);
    }

    /// @dev All free money that is really there. It is less only if the issuer of the token destroyed some of it. What is left would
    /// otherwise be out of reach of the emergency secret. It then takes all of it, also what reservations would need.
    function _allFree() private view returns (uint256) {
        return Math.min(_funds.free(), token.balanceOf(address(this)));
    }

    /// @dev Works even after the root was stopped or has expired.
    function _withdraw(address to, uint256 amount) private {
        uint256 e = epoch();
        FundsState f = _funds;
        if (amount > f.free()) revert NotEnoughFunds();
        _funds = newFundsState(f.free() - amount, f.spentIn(e), e);
        token.safeTransfer(to, amount);
    }

    // ------------------------------------------------------------------ two components define these

    function _msgSender() internal view override(Context, ERC2771Context) returns (address) {
        return ERC2771Context._msgSender();
    }

    function _msgData() internal view override(Context, ERC2771Context) returns (bytes calldata) {
        return ERC2771Context._msgData();
    }

    function _contextSuffixLength() internal view override(Context, ERC2771Context) returns (uint256) {
        return ERC2771Context._contextSuffixLength();
    }
}
