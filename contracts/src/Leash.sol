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
/// that specification; test/Conformance.t.sol checks this contract against it.
contract Leash is IERC1271, ERC2771Context, Multicall, ReentrancyGuardTransient {
    using SafeCast for uint256;
    using SafeERC20 for IERC20;

    struct Settings {
        IERC20 token; //              the only token that budgets are counted in
        address emergencyAddress; //  where `emergencyWithdraw` sends the money
        uint32 period; //             seconds per epoch; 86400 means UTC days
        uint32 maxTerm; //            how many seconds a reservation may last; with 0 anyone can release it at once
        uint8 maxDepth;
        bool pqOnly; //               refuse nodes whose authority a quantum computer could forge
        uint80 cap; //                the root's cap per epoch
        uint40 expiry; //             from then on, all nodes are inactive unless the owner sets a later time
        bytes32 stopHash; //          hash of the secret that stops the root
        bytes32 emergencyHash; //     hash of the emergency secret
    }

    struct Status {
        uint40 parent;
        uint8 depth;
        bool stopped;
        bool restricted;
        bool classical;
        uint40 expiry;
        uint32 epoch;
        uint80 used;
    }

    struct Limits {
        uint80 cap;
        uint80 floor;
        uint80 childFloors; // the sum of the floors of its children, without those that were stopped
    }

    struct Node {
        Status status;
        Limits limits;
        address authority; // the account that acts for it
        bytes32 stopHash; // hash of the secret that stops it
    }

    enum Kind {
        None,
        OneTime,
        Stream
    }

    /// @notice Money set aside for one payee, who collects it later.
    struct Reservation {
        uint40 node;
        uint32 epoch;
        uint40 expiry;
        Kind kind;
        uint8 treeHeight;
        uint16 chainLength;
        uint32 claimed; // units of a stream that were already paid out
        uint80 left;
        address payee;
        uint80 price; // per unit of a stream
        bytes32 commitment; // Merkle root of a stream, or hash of the secret of a one-time payment
    }

    struct Funds {
        uint112 free; //  money that is not reserved
        uint112 total; // the money of `epoch`: the free money and what was already spent or reserved in it
        uint32 epoch;
    }

    bytes32 private constant TRANSFER_TYPE = keccak256(
        "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );

    Signers public immutable signers;
    IERC20 public immutable token;
    address public immutable emergencyAddress;
    uint256 public immutable period;
    uint256 public immutable maxTerm;
    uint256 public immutable maxDepth;
    bool public immutable pqOnly;
    bytes32 public immutable emergencyHash;

    Funds private _funds;
    uint112 public reserved; // the sum of `left` over all reservations
    uint40 public size;
    mapping(uint256 node => Node) private _nodes;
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
    error NotActive(uint256 node); //         stopped or expired, itself or a node above it
    error AlreadyStopped(uint256 node);
    error PayeeNotAllowed(uint256 node, address payee);
    error OverCap(uint256 node);
    error NotEnoughFunds();
    error BadLimits(); //                     needs childFloors <= floor <= cap, and floor == cap at the root
    error ChildFloorsTooHigh(uint256 node); // the floors of its children would add up to more than its own
    error TooDeep();
    error PostQuantumOnly();
    error NothingToDo();
    error TooEarly(uint256 expiry);
    error TooLong(); //                       a reservation may not last longer than `maxTerm`
    error OtherNumber(uint256 next); //       the new node would get this number

    constructor(Settings memory s, address authority, Signers signers_, address forwarder) ERC2771Context(forwarder) {
        if (address(s.token).code.length == 0 || s.period < 60 || s.maxDepth > 32) revert BadSettings();
        // With any of these, the emergency withdrawal would lose the money or never work, or stopping the root would tell its
        // secret to everybody.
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
        size = 1;
        Node storage root = _nodes[0];
        root.status.expiry = s.expiry;
        root.limits = Limits(s.cap, s.cap, 0);
        root.authority = authority;
        root.stopHash = s.stopHash;
        emit NodeAdded(0, 0, s.cap, s.cap, s.expiry);
        emit AuthoritySet(0, authority, false);
    }

    // ------------------------------------------------------------------ what a node can do

    /// @dev The caller is whoever sent the transaction. If it came through the forwarder, it is whoever signed the request.
    modifier onlyAuthority(uint256 by) {
        if (by >= size) revert NoSuchNode(by);
        if (_msgSender() != _nodes[by].authority) revert OtherAuthority(by);
        _;
    }

    /// @notice Like `multicall`, but a call that fails is skipped. One signature can so cover independent calls for many
    /// nodes of one authority. Calls that need each other belong into `multicall`. Whoever shares a budget with the signer, or
    /// can change it, can decide which calls still find enough of it. If all calls fail, all of it reverts. So inside another
    /// list, a list whose calls may all fail needs one more that always works, such as `recordDeposit`.
    /// @param gasEach How much gas each call may use. If there is less, all of it reverts. Otherwise a wallet that looks for
    /// the smallest amount of gas would find one at which every call is skipped. Choose far more than a call needs: what is not
    /// used costs nothing, and with a number that is just enough, whoever sends the request decides what is skipped.
    function tryMulticall(uint256 gasEach, bytes[] calldata data) external nonReentrantView {
        bytes memory context = msg.sender == _msgSender() ? bytes("") : msg.data[msg.data.length - _contextSuffixLength():];
        bool any;
        for (uint256 i; i < data.length; ++i) {
            bytes memory input = bytes.concat(data[i], context); // before the gas is checked, because it costs gas
            // A call gets at most 63/64 of what is left here (EIP-150). The 1,000 are more than what the call itself costs.
            if (gasleft() - gasleft() / 64 < gasEach + 1000) revert TooLittleGas();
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

    function pay(uint40 by, address payee, uint80 amount) external nonReentrant onlyAuthority(by) {
        _spend(by, payee, amount);
        emit Paid(by, payee, amount);
        token.safeTransfer(payee, amount);
    }

    function reserveOneTimePayment(uint40 by, bytes32 salt, address payee, uint80 amount, uint40 expiry, bytes32 secretHash)
        external
        nonReentrant
        onlyAuthority(by)
    {
        bytes32 id = reservationId(by, salt);
        // Also refuses tokens without EIP-3009, with which a one-time payment could be neither collected nor released.
        if (IERC3009(address(token)).authorizationState(address(this), id)) revert NothingToDo();
        _reserve(id, Reservation(by, epoch(), expiry, Kind.OneTime, 0, 0, 0, amount, payee, 0, secretHash));
    }

    function reserveStream(
        uint40 by,
        bytes32 salt,
        address payee,
        uint80 price,
        uint40 expiry,
        uint16 chainLength,
        uint8 treeHeight,
        bytes32 root
    ) external nonReentrant onlyAuthority(by) {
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
    function addNode(
        uint40 by,
        uint40 p,
        uint40 next,
        uint80 cap,
        uint80 floor,
        uint40 expiry,
        address authority,
        bytes32 stopHash
    ) external nonReentrant onlyAuthority(by) {
        _requireAbove(by, p);
        if (!_active(p)) revert NotActive(p); // then `by`, which is on the path, is active too
        Node storage parent = _nodes[p];
        if (floor > cap) revert BadLimits();
        if (uint256(parent.limits.childFloors) + floor > parent.limits.floor) revert ChildFloorsTooHigh(p);
        uint8 depth = parent.status.depth + 1;
        if (depth > maxDepth) revert TooDeep();
        uint32 e = epoch();
        uint40 v = size++;
        if (next != 0 && next != v) revert OtherNumber(v);
        bool classical = _classical(authority);
        _nodes[v] = Node({
            status: Status(p, depth, false, false, classical, expiry, e, 0),
            limits: Limits(cap, floor, 0),
            authority: authority,
            stopHash: stopHash
        });
        _charge(p, floor, _fundsAt(e), e);
        _replaceChildFloor(p, 0, floor, e);
        emit NodeAdded(v, p, cap, floor, expiry);
        emit AuthoritySet(v, authority, classical);
    }

    function setLimits(uint40 by, uint40 v, uint80 cap, uint80 floor, uint40 expiry) external nonReentrant onlyAuthority(by) {
        _requireMayChange(by, v);
        _requireNotStopped(v);
        Node storage n = _nodes[v];
        uint256 old = n.limits.floor;
        if (floor > cap || floor < n.limits.childFloors || (v == 0 && floor != cap)) revert BadLimits();
        uint32 e = epoch();
        uint256 used = _used(n.status, n.limits, e);
        n.limits.cap = cap;
        n.limits.floor = floor;
        n.status.expiry = expiry;
        emit LimitsSet(v, cap, floor, expiry);
        if (v == 0) return;
        uint256 p = n.status.parent;
        if (uint256(_nodes[p].limits.childFloors) - old + floor > _nodes[p].limits.floor) revert ChildFloorsTooHigh(p);
        uint256 was = Math.max(old, used);
        uint256 next = Math.max(floor, used);
        _charge(p, Math.saturatingSub(next, was), _fundsAt(e), e);
        _refund(p, Math.saturatingSub(was, next), e);
        _replaceChildFloor(p, old, floor, e);
    }

    function setAuthority(uint40 by, uint40 v, address authority) external nonReentrant onlyAuthority(by) {
        _requireMayChange(by, v);
        bool classical = _classical(authority);
        if (classical && v == 0) revert PostQuantumOnly();
        _nodes[v].authority = authority;
        _nodes[v].status.classical = classical;
        emit AuthoritySet(v, authority, classical);
    }

    function setStopHash(uint40 by, uint40 v, bytes32 stopHash) external nonReentrant onlyAuthority(by) {
        _requireMayChange(by, v);
        _nodes[v].stopHash = stopHash;
        emit StopHashSet(v, stopHash);
    }

    function restrictPayees(uint40 by, uint40 v, bool on) external nonReentrant onlyAuthority(by) {
        _requireMayChange(by, v);
        _nodes[v].status.restricted = on;
        emit PayeesRestricted(v, on);
    }

    function allowPayee(uint40 by, uint40 v, address payee, bool ok) external nonReentrant onlyAuthority(by) {
        _requireMayChange(by, v);
        allowed[v][payee] = ok;
        emit PayeeAllowed(v, payee, ok);
    }

    function stopNode(uint40 by, uint40 v) external nonReentrant onlyAuthority(by) {
        _requireAbove(by, v);
        _requireMayAct(by);
        _stopNode(v);
        emit NodeStopped(v, false);
    }

    function withdraw(address to, uint112 amount) external nonReentrant onlyAuthority(0) {
        _withdraw(to, amount);
        emit Withdrawn(to, amount);
    }

    /// @notice For tokens of another kind that somebody sent to the vault.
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
    function recordDeposit() external nonReentrant returns (uint256 amount) {
        Funds memory f = _funds;
        // A one-time payment that was collected but not released yet still counts as reserved. So this may count too
        // little, but never too much.
        amount = Math.saturatingSub(token.balanceOf(address(this)), uint256(f.free) + reserved);
        if (amount == 0) return 0;
        uint32 e = epoch();
        _storeFunds(f.free + amount, _fundsAt(e) + amount, e);
        emit DepositRecorded(amount);
    }

    /// @notice Stop a node with its secret. Needs no signature. It also works if the node has expired, or if a node above it
    /// has expired or was stopped.
    function stopWithSecret(uint256 v, bytes32 secret) external nonReentrant {
        if (v >= size) revert NoSuchNode(v);
        if (hashOf(secret) != _nodes[v].stopHash) revert BadSecret();
        _stopNode(v);
        emit NodeStopped(v, true);
    }

    /// @notice Send all free money to the emergency address. Needs no signature, so it works when the root's keys are lost
    /// and when the chain's signature checks are switched off. Reservations stay as they are.
    function emergencyWithdraw(bytes32 secret) external nonReentrant {
        if (hashOf(secret) != emergencyHash) revert BadSecret();
        uint256 amount = _funds.free;
        _withdraw(emergencyAddress, amount);
        emit EmergencyWithdrawal(amount);
    }

    /// @notice Claim a stream up to link `link` of chain `chain`. The money goes to the payee, whoever calls.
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
    function release(bytes32 id) external nonReentrant {
        Reservation memory r = _reservations[id];
        if (r.left == 0) revert NothingToDo();
        // The token knows whether a one-time payment was collected. If it was, the money has already left the vault.
        bool collected = r.kind == Kind.OneTime && IERC3009(address(token)).authorizationState(address(this), id);
        if (!collected && block.timestamp < r.expiry && _msgSender() != r.payee) revert TooEarly(r.expiry);
        _reservations[id].left = 0;
        reserved -= r.left;
        if (collected) {
            emit Claimed(id, r.payee, r.left);
            return;
        }
        uint32 e = epoch();
        uint256 limit = _fundsAt(e);
        if (r.epoch == e) _refund(r.node, r.left, e);
        else limit += r.left;
        _storeFunds(uint256(_funds.free) + r.left, limit, e);
        emit Released(id, r.node, r.left);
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
        bool good = tag == "LEASH" && r.kind == Kind.OneTime && r.left != 0 && hashOf(secret) == r.commitment
            && hash == oneTimePaymentDigest(id);
        return good ? IERC1271.isValidSignature.selector : bytes4(0xffffffff);
    }

    /// @notice The hash that the token asks the vault about when the one-time payment `id` is collected.
    function oneTimePaymentDigest(bytes32 id) public view returns (bytes32) {
        Reservation memory r = _reservations[id];
        return MessageHashUtils.toTypedDataHash(
            IERC3009(address(token)).DOMAIN_SEPARATOR(),
            keccak256(abi.encode(TRANSFER_TYPE, address(this), r.payee, uint256(r.left), uint256(0), uint256(r.expiry), id))
        );
    }

    /// @notice Secrets are stored as this hash: those that stop a node, the emergency secret, and those of one-time payments.
    function hashOf(bytes32 secret) public pure returns (bytes32) {
        return keccak256(abi.encode(secret));
    }

    // ------------------------------------------------------------------ views

    /// @dev Fits: a period has at least 60 seconds, so 32 bits last for 8,000 years.
    function epoch() public view returns (uint32) {
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint32(block.timestamp / period);
    }

    function funds() external view returns (Funds memory) {
        return _funds;
    }

    function node(uint256 v) external view returns (Node memory) {
        return _nodes[v];
    }

    function reservation(bytes32 id) external view returns (Reservation memory) {
        return _reservations[id];
    }

    /// @notice The most `v` can spend right now. A payment to an allowed payee is accepted exactly when it is
    /// not zero and fits in here (`pay_iff`).
    function available(uint256 v) external view returns (uint256 amount) {
        if (v >= size || !_active(v)) return 0;
        uint32 e = epoch();
        amount = _funds.free;
        uint256 covered; // by the floors on the way up; the nodes above are not charged for that much
        while (true) {
            Status memory s = _nodes[v].status;
            Limits memory l = _nodes[v].limits;
            uint256 used = _used(s, l, e);
            uint256 cap = v == 0 ? Math.min(l.cap, _fundsAt(e)) : l.cap;
            amount = Math.min(amount, covered + Math.saturatingSub(cap, used));
            if (v == 0) return amount;
            covered += Math.saturatingSub(l.floor, used);
            v = s.parent;
        }
    }

    // ------------------------------------------------------------------ the mechanism

    /// @dev `Node.sync`: a new epoch starts with the floors of the children already counted.
    function _used(Status memory s, Limits memory l, uint32 e) private pure returns (uint256) {
        return s.epoch == e ? s.used : l.childFloors;
    }

    function _setUsed(Node storage n, Status memory s, uint256 used, uint32 e) private {
        s.used = used.toUint80();
        s.epoch = e;
        n.status = s;
    }

    /// @dev `charge`: add `a` to `v`. The parent is charged only for what the floor did not already cover, so
    /// the walk to the root ends early inside a floor. `limit` is the money of this epoch, which the root cannot exceed.
    function _charge(uint256 v, uint256 a, uint256 limit, uint32 e) private {
        while (a != 0) {
            Node storage n = _nodes[v];
            Status memory s = n.status;
            Limits memory l = n.limits;
            uint256 used = _used(s, l, e);
            uint256 next = used + a;
            if (next > l.cap) revert OverCap(v);
            _setUsed(n, s, next, e);
            if (v == 0) {
                if (next > limit) revert NotEnoughFunds();
                return;
            }
            a = Math.max(l.floor, next) - Math.max(l.floor, used);
            v = s.parent;
        }
    }

    /// @dev `refund`: the exact reverse of `_charge` (`refund_is_exact`). It cannot fail.
    function _refund(uint256 v, uint256 a, uint32 e) private {
        while (a != 0) {
            Node storage n = _nodes[v];
            Status memory s = n.status;
            Limits memory l = n.limits;
            uint256 used = _used(s, l, e);
            uint256 next = Math.saturatingSub(used, a);
            _setUsed(n, s, next, e);
            if (v == 0) return;
            a = Math.max(l.floor, used) - Math.max(l.floor, next);
            v = s.parent;
        }
    }

    /// @dev `replaceChildFloor`: replace one floor in the sum of the child floors of `p`. The counter is first brought into
    /// this epoch, so a floor that is given up can be spent by others only from the next epoch on.
    function _replaceChildFloor(uint256 p, uint256 old, uint256 next, uint32 e) private {
        Node storage n = _nodes[p];
        Status memory s = n.status;
        Limits memory l = n.limits;
        _setUsed(n, s, _used(s, l, e), e);
        n.limits.childFloors = (uint256(l.childFloors) - old + next).toUint80();
    }

    /// @dev `fundsAt`: the money of this epoch, which is the free money and what was already spent or reserved in it. It limits
    /// the root's budget. Otherwise a node could have a floor that is not covered by money any more.
    function _fundsAt(uint32 e) private view returns (uint256) {
        Funds memory f = _funds;
        return f.epoch == e ? f.total : f.free;
    }

    function _storeFunds(uint256 free, uint256 limit, uint32 e) private {
        _funds = Funds(free.toUint112(), limit.toUint112(), e);
    }

    function _active(uint256 v) private view returns (bool active) {
        while (true) {
            Status memory s = _nodes[v].status;
            active = !s.stopped && block.timestamp < s.expiry;
            if (!active || v == 0) return active;
            v = s.parent;
        }
    }

    function _requireNotStopped(uint256 v) private view {
        while (true) {
            Status memory s = _nodes[v].status;
            if (s.stopped) revert NotActive(v);
            if (v == 0) return;
            v = s.parent;
        }
    }

    function _requirePayeeAllowed(uint256 v, address payee) private view {
        while (true) {
            Status memory s = _nodes[v].status;
            if (s.restricted && !allowed[v][payee]) revert PayeeNotAllowed(v, payee);
            if (v == 0) return;
            v = s.parent;
        }
    }

    /// @dev `by` is `v` or an ancestor of `v`.
    function _requireAbove(uint256 by, uint256 v) private view {
        if (v >= size) revert NoSuchNode(v);
        for (uint256 u = v; u != by; u = _nodes[u].status.parent) {
            if (u == 0) revert NotAbove(by, v);
        }
    }

    /// @dev The root may always act, also after it has expired or was stopped.
    function _requireMayAct(uint256 by) private view {
        if (by != 0 && !_active(by)) revert NotActive(by);
    }

    /// @dev Only a node above may change the settings of a node. The root may also change its own (`step_limits`).
    function _requireMayChange(uint256 by, uint256 v) private view {
        _requireAbove(by, v);
        if (by == v && v != 0) revert NotAbove(by, v);
        _requireMayAct(by);
    }

    // ------------------------------------------------------------------ actions

    /// @dev Take `a` out of the free money and out of the budgets of `v` and all nodes above it.
    function _spend(uint256 v, address payee, uint256 a) private {
        uint32 e = epoch();
        uint256 free = _funds.free;
        uint256 limit = _fundsAt(e);
        if (a == 0) revert NothingToDo();
        if (a > free) revert NotEnoughFunds();
        if (!_active(v)) revert NotActive(v);
        _requirePayeeAllowed(v, payee);
        _charge(v, a, limit, e);
        _storeFunds(free - a, limit, e);
    }

    function _reserve(bytes32 id, Reservation memory r) private {
        if (_reservations[id].kind != Kind.None) revert AlreadyReserved(id);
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

    /// @dev Final: nothing ever clears the flag (`stop_is_final`).
    function _stopNode(uint256 v) private {
        Node storage n = _nodes[v];
        if (n.status.stopped) revert AlreadyStopped(v);
        if (v != 0) _replaceChildFloor(n.status.parent, n.limits.floor, 0, epoch());
        n.status.stopped = true;
    }

    /// @dev Works even after the root was stopped or has expired.
    function _withdraw(address to, uint256 amount) private {
        uint32 e = epoch();
        uint256 free = _funds.free;
        if (amount > free) revert NotEnoughFunds();
        _storeFunds(free - amount, _fundsAt(e) - amount, e);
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
