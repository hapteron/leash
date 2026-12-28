// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Test} from "forge-std/Test.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";
import {Bytes} from "@openzeppelin/contracts/utils/Bytes.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC2771Forwarder} from "@openzeppelin/contracts/metatx/ERC2771Forwarder.sol";
import {Forwarder} from "../../src/Forwarder.sol";
import {Signers} from "../../src/Signers.sol";
import {Leash} from "../../src/Leash.sol";
import {LeashFactory} from "../../src/LeashFactory.sol";
import {IActions} from "./IActions.sol";
import {TestDollar} from "./TestDollar.sol";
import {FakeMlDsa} from "./FakePrecompiles.sol";

/// @dev Everything a test needs to act as an owner, an agent or a payee. The vault under test is the real,
/// unmodified bytecode, created by the real factory. What is signed, and how it is signed, is written down here a second time,
/// from EIP-712 and Hapteron's protocol and not from the contracts.
abstract contract LeashTest is Test {
    address internal constant PRECOMPILE = 0x786C617965720000000000000000000000000100;
    address internal constant EMERGENCY_ADDRESS = address(0x4EF6E);
    uint256 internal constant CURVE_ORDER = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;
    bytes32 internal constant EMERGENCY_SECRET = "emergency secret";
    bytes32 internal constant ROOT_STOP_SECRET = "root stop secret";
    uint256 internal constant ROOT = uint256(keccak256("root key"));

    struct Key {
        bool classical;
        uint256 secret;
    }

    TestDollar internal usd;
    LeashFactory internal factory;
    Signers internal signers;
    Forwarder internal forwarder;
    Leash internal vault;
    uint256 internal nextNonce;
    mapping(address vault => mapping(uint256 node => Key)) internal keys;

    function _base() internal {
        vm.etch(PRECOMPILE, address(new FakeMlDsa()).code);
        usd = new TestDollar();
        factory = new LeashFactory();
        signers = factory.signers();
        forwarder = factory.forwarder();
    }

    function _settings() internal view returns (Leash.Settings memory) {
        return Leash.Settings({
            token: IERC20(address(usd)),
            emergencyAddress: EMERGENCY_ADDRESS,
            period: 1 days,
            maxTerm: 366 days,
            maxDepth: 6,
            pqOnly: false,
            cap: 100e6,
            expiry: uint32(block.timestamp + 365 days),
            stopHash: _rootStopHash(ROOT_STOP_SECRET),
            emergencyHash: _hash("emergency", EMERGENCY_SECRET)
        });
    }

    function _create(Leash.Settings memory s) internal returns (Leash v) {
        v = Leash(factory.create(s, _authority(Key(false, ROOT)), bytes32(nextNonce++)));
        keys[address(v)][0] = Key(false, ROOT);
    }

    // ---------------------------------------------------------------- keys and signatures

    /// @dev A vault stores the hash of a secret together with what the secret is for.
    function _hash(bytes32 purpose, bytes32 secret) internal pure returns (bytes32) {
        return keccak256(bytes.concat(purpose, secret));
    }

    function _rootStopHash(bytes32 secret) internal pure returns (bytes32) {
        return _hash("stop", secret);
    }

    /// @dev The hash of the secret that stops a child of `parent` also contains the vault.
    function _stopHash(uint256 parent, bytes32 secret) internal view returns (bytes32) {
        return keccak256(
            bytes.concat(
                "stop", bytes28(0), bytes32(block.chainid), bytes32(uint256(uint160(address(vault)))), bytes32(parent), secret
            )
        );
    }

    function _paymentHash(bytes32 secret) internal pure returns (bytes32) {
        return _hash("payment", secret);
    }

    /// @dev The account of a key. For a post-quantum key, its signer is created if that has not happened yet.
    function _authority(Key memory k) internal returns (address) {
        return k.classical ? vm.addr(k.secret) : signers.create(_publicKey(k.secret));
    }

    function _id(Key memory k) internal returns (address) {
        return _authority(k);
    }

    function _account(Key memory k) internal view returns (address) {
        return k.classical ? vm.addr(k.secret) : signers.addressOf(_publicKey(k.secret));
    }

    function _publicKey(uint256 secret) internal pure returns (bytes memory key) {
        key = new bytes(1952);
        bytes32 filler = keccak256(abi.encode("test key", secret));
        for (uint256 i = 32; i <= 1952; i += 32) {
            assembly ("memory-safe") {
                mstore(add(key, i), add(filler, i))
            }
        }
    }

    /// @dev A wallet signs the hash itself, a post-quantum key signs Hapteron's statement about it.
    function _sign(Key memory k, bytes32 hash) internal pure returns (bytes memory) {
        if (k.classical) {
            (uint8 v, bytes32 r, bytes32 s) = vm.sign(k.secret, hash);
            return abi.encodePacked(r, s, v);
        }
        return _signStatement(k, _statement("leash", 4, abi.encode(hash)));
    }

    function _signStatement(Key memory k, bytes32 m) internal pure returns (bytes memory) {
        return abi.encodePacked(sha256(abi.encodePacked(_publicKey(k.secret), m)), new bytes(3309 - 32));
    }

    /// @dev What is signed: the mark, the name of the domain with its length, the kind, the content.
    function _statement(bytes memory domain, uint8 kind, bytes memory content) internal pure returns (bytes32) {
        return sha256(abi.encodePacked("Hapteron/1", uint24(domain.length), domain, kind, content));
    }

    uint256 internal constant GAS = 3_000_000;

    /// @dev The hash that is signed for a request, written down here a second time.
    function _digest(ERC2771Forwarder.ForwardRequestData memory r) internal view returns (bytes32) {
        bytes32 domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("LEASH"),
                keccak256("1"),
                block.chainid,
                forwarder
            )
        );
        bytes32 content = keccak256(
            abi.encode(
                keccak256(
                    "ForwardRequest(address from,address to,uint256 value,uint256 gas,uint256 nonce,uint48 deadline,bytes data)"
                ),
                r.from,
                r.to,
                r.value,
                r.gas,
                forwarder.nonces(r.from),
                r.deadline,
                keccak256(r.data)
            )
        );
        return keccak256(abi.encodePacked(hex"1901", domain, content));
    }

    /// @dev A signed request of a key to the vault under test.
    function _signed(Key memory k, bytes memory data) internal view returns (ERC2771Forwarder.ForwardRequestData memory r) {
        r = ERC2771Forwarder.ForwardRequestData(_account(k), address(vault), 0, GAS, uint48(block.timestamp), data, "");
        r.signature = _sign(k, _digest(r));
    }

    // ---------------------------------------------------------------- requests

    function _one(bytes memory action) internal pure returns (bytes[] memory actions) {
        actions = new bytes[](1);
        actions[0] = action;
    }

    function _two(bytes memory a, bytes memory b) internal pure returns (bytes[] memory actions) {
        actions = new bytes[](2);
        actions[0] = a;
        actions[1] = b;
    }

    /// @dev The tests write a call without the node that acts, and without the salt of a reservation. This adds them.
    function _call(uint256 by, bytes memory action, bytes32 salt) internal pure returns (bytes memory) {
        bytes4 kind = bytes4(action);
        bytes memory args = Bytes.slice(action, 4);
        if (kind == IActions.pay.selector) return bytes.concat(Leash.pay.selector, abi.encode(by), args);
        if (kind == IActions.reserveOneTimePayment.selector) {
            return bytes.concat(Leash.reserveOneTimePayment.selector, abi.encode(by, salt), args);
        }
        if (kind == IActions.reserveStream.selector) {
            return bytes.concat(Leash.reserveStream.selector, abi.encode(by, salt), args);
        }
        if (kind == IActions.addNode.selector) return bytes.concat(Leash.addNode.selector, abi.encode(by), args);
        if (kind == IActions.setLimits.selector) return bytes.concat(Leash.setLimits.selector, abi.encode(by), args);
        if (kind == IActions.setAuthority.selector) return bytes.concat(Leash.setAuthority.selector, abi.encode(by), args);
        if (kind == IActions.setStopHash.selector) return bytes.concat(Leash.setStopHash.selector, abi.encode(by), args);
        if (kind == IActions.restrictPayees.selector) return bytes.concat(Leash.restrictPayees.selector, abi.encode(by), args);
        if (kind == IActions.allowPayee.selector) return bytes.concat(Leash.allowPayee.selector, abi.encode(by), args);
        if (kind == IActions.stopNode.selector) return bytes.concat(Leash.stopNode.selector, abi.encode(by), args);
        return action; // withdraw and withdrawOtherToken belong to the root
    }

    /// @dev Send one action through the forwarder, signed with the key on record for `by`. Returns the id that a reservation
    /// would get. If it fails, the same call straight from the account has to fail too, and tells the reason.
    function _do(uint256 by, bytes memory action) internal returns (bytes32 id) {
        id = vault.reservationId(by, bytes32(nextNonce));
        bytes memory data = _call(by, action, bytes32(nextNonce++));
        Key memory k = keys[address(vault)][by];
        if (k.secret == 0) k = Key(true, 1);
        try forwarder.execute(_signed(k, data)) {}
        catch {
            vm.prank(_account(k));
            Address.functionCall(address(vault), data);
            revert("the forwarder refused what the vault accepts");
        }
    }

    /// @dev Like `_do`, but the action has to fail with exactly this error.
    function _fails(uint256 by, bytes memory action, bytes memory err) internal {
        (bool done, bytes memory why) = address(this).call(abi.encodeCall(this.act, (by, action)));
        assertFalse(done);
        assertEq(why, err);
    }

    function act(uint256 by, bytes memory action) external {
        require(msg.sender == address(this));
        _do(by, action);
    }

    function _addNode(uint256 by, uint256 parent, uint256 cap, uint256 floor) internal returns (uint256 v) {
        return _addNode(by, parent, cap, floor, block.timestamp + 30 days, false);
    }

    function _addNode(uint256 by, uint256 parent, uint256 cap, uint256 floor, uint256 expiry, bool classical)
        internal
        returns (uint256 v)
    {
        v = vault.size();
        Key memory k = Key(classical, _secret(v));
        _do(by, _addNodeAction(parent, cap, floor, expiry, k, bytes32(v)));
        keys[address(vault)][v] = k;
    }

    function _secret(uint256 v) internal view returns (uint256) {
        return uint256(keccak256(abi.encode("node key", address(vault), v, nextNonce))) % (CURVE_ORDER - 1) + 1;
    }

    function _addNodeAction(uint256 parent, uint256 cap, uint256 floor, uint256 expiry, Key memory k, bytes32 stopSecret)
        internal
        returns (bytes memory)
    {
        return abi.encodeCall(
            IActions.addNode,
            (uint32(parent), 0, uint80(cap), uint80(floor), uint32(expiry), _id(k), _stopHash(parent, stopSecret))
        );
    }

    function _pay(address payee, uint256 amount) internal pure returns (bytes memory) {
        return abi.encodeCall(IActions.pay, (payee, uint80(amount)));
    }

    function _fund(uint256 amount) internal {
        usd.mint(address(vault), amount);
        vault.recordDeposit();
    }

    // ---------------------------------------------------------------- hash chains, written independently

    function _step(bytes32 id, uint256 chain, uint256 k, bytes32 x) internal pure returns (bytes32) {
        k; // the position is not hashed any more: the salt already belongs to one chain
        return keccak256(abi.encode(keccak256(abi.encode(id, chain)), x));
    }

    /// @dev Link `k` of a chain whose last link (number `chainLength`) is `last`.
    function _link(bytes32 id, uint256 chain, uint256 chainLength, bytes32 last, uint256 k) internal pure returns (bytes32 x) {
        x = last;
        for (uint256 i = chainLength; i > k; --i) {
            x = _step(id, chain, i - 1, x);
        }
    }

    /// @dev What the tree has for a chain: one step further than link 0.
    function _leaf(bytes32 id, uint256 chain, uint256 chainLength, bytes32 last) internal pure returns (bytes32) {
        return _step(id, chain, 0, _link(id, chain, chainLength, last, 0));
    }

    /// @dev The library sorts each pair before it hashes them.
    function _pair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b)) : keccak256(abi.encode(b, a));
    }

    /// @dev Whether node `by` can do this now.
    function _can(uint256 by, bytes memory action) internal returns (bool done) {
        (done,) = address(this).call(abi.encodeCall(this.act, (by, action)));
    }

    /// @dev The last link of a chain, which is secret.
    function _last(bytes32 seed, uint256 chain) internal pure returns (bytes32) {
        return keccak256(abi.encode("last", seed, chain));
    }

    /// @dev What an agent puts where an x402 payload expects a signature.
    function _oneTimeSignature(bytes32 id, bytes32 secret) internal pure returns (bytes memory) {
        return abi.encode(bytes32("LEASH"), id, secret);
    }
}
