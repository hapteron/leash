// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {ERC2771Forwarder} from "@openzeppelin/contracts/metatx/ERC2771Forwarder.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Errors} from "@openzeppelin/contracts/utils/Errors.sol";
import {Forwarder} from "../src/Forwarder.sol";
import {Leash} from "../src/Leash.sol";
import {Signers} from "../src/Signers.sol";
import {IActions} from "./support/IActions.sol";
import {LeashTest} from "./support/LeashTest.sol";
import {FakeSlhDsa} from "./support/FakePrecompiles.sol";

/// @dev A contract account as wallets for agents use it: it calls others, and confirms signatures of its owner.
contract SmartAccount is IERC1271 {
    address private immutable _owner = msg.sender;

    function run(address to, bytes calldata data) external {
        require(msg.sender == _owner);
        (bool ok, bytes memory why) = to.call(data);
        if (!ok) {
            assembly { revert(add(why, 0x20), mload(why)) }
        }
    }

    function isValidSignature(bytes32 hash, bytes calldata signature) external pure returns (bytes4) {
        return ECDSA.recover(hash, signature) == address(0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf)  // key 1
            ? IERC1271.isValidSignature.selector
            : bytes4(0xffffffff);
    }
}

/// @dev A contract account whose check of a signature costs as much gas as one that checks P-256 in Solidity. Its owner has key 1.
contract CostlyAccount is IERC1271 {
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        uint256 start = gasleft();
        while (start - gasleft() < 300_000) {}
        return ECDSA.recover(hash, signature) == address(0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf)
            ? IERC1271.isValidSignature.selector
            : bytes4(0xffffffff);
    }
}

/// @dev A worthless token. When the owner removes it, it sends a request that is waiting.
contract BusyToken {
    Forwarder private immutable _forwarder;
    bytes private _request;
    bool public tried;

    constructor(Forwarder f) {
        _forwarder = f;
    }

    function load(ERC2771Forwarder.ForwardRequestData calldata r) external {
        _request = abi.encode(r);
    }

    function transfer(address, uint256) external returns (bool) {
        if (_request.length != 0) {
            tried = true;
            try _forwarder.execute(abi.decode(_request, (ERC2771Forwarder.ForwardRequestData))) {} catch {}
        }
        return true;
    }
}

contract LongReasonToken {
    function transfer(address, uint256) external pure returns (bool) {
        assembly ("memory-safe") {
            revert(0, 420000)
        }
    }
}

/// @notice Who can make the vault do something: direct calls, signed requests, nonces, deadlines, several calls at once.
contract RequestsTest is LeashTest {
    address private constant SHOP = address(0x5409);
    uint256 private constant GAS_EACH = 1_000_000;
    uint256 private agent;
    uint256 private classic;

    function setUp() public {
        vm.warp(1_800_000_000);
        _base();
        vault = _create(_settings());
        _fund(1000e6);
        agent = _addNode(0, 0, 50e6, 0);
        classic = _addNode(0, 0, 5e6, 0, block.timestamp + 30 days, true);
    }

    function _key(uint256 v) private view returns (Key memory) {
        return keys[address(vault)][v];
    }

    function _payFrom(uint256 v, uint256 amount) private pure returns (bytes memory) {
        return abi.encodeCall(Leash.pay, (uint32(v), SHOP, uint80(amount)));
    }

    function _refused(ERC2771Forwarder.ForwardRequestData memory r) private {
        vm.expectRevert(abi.encodeWithSelector(ERC2771Forwarder.ERC2771ForwarderInvalidSigner.selector, r.from, r.from));
        forwarder.execute(r);
    }

    function test_agents_pay_with_both_kinds_of_key() public {
        _do(agent, _pay(SHOP, 3e6));
        _do(classic, _pay(SHOP, 2e6));
        assertEq(usd.balanceOf(SHOP), 5e6);
    }

    /// @dev An existing wallet needs no signature for the vault. It simply calls it, as any other contract.
    function test_accounts_can_call_the_vault_themselves() public {
        vm.prank(_account(_key(classic)));
        vault.pay(uint32(classic), SHOP, 1e6);
        SmartAccount wallet = new SmartAccount();
        uint256 v = vault.size();
        _do(0, abi.encodeCall(IActions.addNode, (0, 0, 10e6, 0, uint32(block.timestamp + 1 days), address(wallet), 0)));
        assertTrue(vault.node(v).status.classical);
        wallet.run(address(vault), _payFrom(v, 2e6));
        assertEq(usd.balanceOf(SHOP), 3e6);
        // it can also sign, and somebody else sends the request
        ERC2771Forwarder.ForwardRequestData memory r = ERC2771Forwarder.ForwardRequestData(
            address(wallet), address(vault), 0, GAS, uint48(block.timestamp), _payFrom(v, 4e6), ""
        );
        r.signature = _sign(Key(true, 1), _digest(r));
        forwarder.execute(r);
        assertEq(usd.balanceOf(SHOP), 7e6);
        r.signature = _sign(Key(true, 2), _digest(r));
        vm.expectRevert();
        forwarder.execute(r);
        // nobody else can use the node
        vm.expectRevert(abi.encodeWithSelector(Leash.OtherAuthority.selector, v));
        vault.pay(uint32(v), SHOP, 1);
    }

    /// @dev Whoever is not the forwarder cannot name another sender by adding an address to a call.
    function test_an_address_behind_a_call_means_nothing() public {
        address root = _account(_key(0));
        bytes memory data = bytes.concat(abi.encodeCall(Leash.withdraw, (SHOP, 1e6)), bytes20(root));
        (bool ok,) = address(vault).call(data);
        assertFalse(ok);
        // nor through the forwarder, by putting it into one of several calls
        bytes[] memory calls = new bytes[](1);
        calls[0] = data;
        ERC2771Forwarder.ForwardRequestData memory r = _signed(_key(agent), abi.encodeCall(vault.multicall, (calls)));
        vm.expectRevert();
        forwarder.execute(r);
        assertEq(usd.balanceOf(SHOP), 0);
        assertFalse(vault.isTrustedForwarder(address(this)));
    }

    function test_anyone_may_send_a_signed_request() public {
        ERC2771Forwarder.ForwardRequestData memory r = _signed(_key(agent), _payFrom(agent, 1e6));
        vm.prank(address(0xBAD));
        forwarder.execute(r);
        assertEq(usd.balanceOf(SHOP), 1e6);
    }

    function test_a_signature_works_once() public {
        ERC2771Forwarder.ForwardRequestData memory r = _signed(_key(agent), _payFrom(agent, 1e6));
        forwarder.execute(r);
        assertEq(forwarder.nonces(r.from), 1);
        _refused(r);
    }

    function test_a_request_expires() public {
        ERC2771Forwarder.ForwardRequestData memory r = _signed(_key(agent), _payFrom(agent, 1e6));
        vm.warp(r.deadline + 1);
        vm.expectRevert(abi.encodeWithSelector(ERC2771Forwarder.ERC2771ForwarderExpiredRequest.selector, r.deadline));
        forwarder.execute(r);
    }

    /// @dev Every part of a request is covered by its signature, for both kinds of key.
    function test_any_change_invalidates_the_signature() public {
        address twin = address(_create(_settings()));
        uint256[2] memory who = [agent, classic];
        for (uint256 k; k < 2; ++k) {
            ERC2771Forwarder.ForwardRequestData memory r = _signed(_key(who[k]), _payFrom(who[k], 1));
            for (uint256 i; i < 7; ++i) {
                ERC2771Forwarder.ForwardRequestData memory forged =
                    abi.decode(abi.encode(r), (ERC2771Forwarder.ForwardRequestData));
                if (i == 0) forged.from = _account(_key(0));
                if (i == 1) forged.to = twin;
                if (i == 2) forged.gas += 1;
                if (i == 3) forged.deadline += 1;
                if (i == 4) forged.data = _payFrom(who[k], 2);
                if (i == 5) forged.signature[0] ^= 0x01;
                if (i == 6) forged.signature = bytes.concat(forged.signature, hex"00");
                _refused(forged);
            }
            forwarder.execute(r);
        }
    }

    function test_the_wrong_key_is_refused() public {
        ERC2771Forwarder.ForwardRequestData memory r = _signed(_key(agent), _payFrom(agent, 1e6));
        r.signature = _sign(_key(0), _digest(r));
        _refused(r);
        r.signature = _sign(_key(classic), _digest(r));
        _refused(r);
        r = _signed(_key(classic), _payFrom(classic, 1e6));
        r.signature = _sign(_key(agent), _digest(r));
        _refused(r);
        r.signature = "";
        _refused(r);
        // a good signature of somebody who does not act for this node
        r = _signed(_key(classic), _payFrom(agent, 1e6));
        vm.expectRevert();
        forwarder.execute(r);
    }

    function test_a_signature_is_for_one_chain() public {
        ERC2771Forwarder.ForwardRequestData memory r = _signed(_key(0), abi.encodeCall(Leash.withdraw, (SHOP, 1e6)));
        vm.chainId(1952);
        _refused(r);
    }

    /// @dev What Hapteron signs as another kind of statement, or in another domain, is not a request.
    function test_other_statements_are_not_requests() public {
        ERC2771Forwarder.ForwardRequestData memory r = _signed(_key(agent), _payFrom(agent, 1e6));
        for (uint8 kind = 1; kind <= 8; ++kind) {
            if (kind != 4) r.signature = _signStatement(_key(agent), _statement("leash", kind, abi.encode(_digest(r))));
            else r.signature = _signStatement(_key(agent), _statement("leasg", kind, abi.encode(_digest(r))));
            _refused(r);
        }
    }

    function test_several_calls_happen_as_a_whole_or_not_at_all() public {
        bytes[] memory calls = _two(_payFrom(agent, 30e6), _payFrom(agent, 21e6));
        ERC2771Forwarder.ForwardRequestData memory r = _signed(_key(agent), abi.encodeCall(vault.multicall, (calls)));
        vm.expectRevert();
        forwarder.execute(r);
        assertEq(usd.balanceOf(SHOP), 0);
        assertEq(forwarder.nonces(r.from), 0, "a refused request can be tried again");
        calls = _two(_payFrom(agent, 30e6), _payFrom(agent, 20e6));
        forwarder.execute(_signed(_key(agent), abi.encodeCall(vault.multicall, (calls))));
        assertEq(usd.balanceOf(SHOP), 50e6);
    }

    function test_rights_are_checked_again_for_each_call() public {
        uint256 helper = _addNode(agent, agent, 10e6, 0);
        // the agent stops itself and then asks for one more thing
        bytes[] memory calls = _two(
            abi.encodeCall(Leash.stopNode, (uint32(agent), uint32(agent))),
            abi.encodeCall(Leash.restrictPayees, (uint32(agent), uint32(helper), true))
        );
        vm.prank(_account(_key(agent)));
        vm.expectRevert(abi.encodeWithSelector(Leash.NotActive.selector, agent));
        vault.multicall(calls);
    }

    /// @dev Whoever has the key of a node can see the request that stops it before it is carried out.
    function test_a_node_cannot_block_a_list_that_stops_it() public {
        uint256 other = _addNode(0, 0, 50e6, 0);
        bytes[] memory calls =
            _two(abi.encodeCall(Leash.stopNode, (0, uint32(agent))), abi.encodeCall(Leash.stopNode, (0, uint32(other))));
        ERC2771Forwarder.ForwardRequestData memory r = _signed(_key(0), abi.encodeCall(vault.multicall, (calls)));
        _do(agent, abi.encodeCall(IActions.stopNode, (uint32(agent)))); // first
        forwarder.execute(r);
        assertTrue(vault.node(other).status.stopped);
    }

    /// @dev Otherwise anyone could use up a request by sending it at a moment when it fails.
    function test_a_request_that_fails_is_not_used_up() public {
        ERC2771Forwarder.ForwardRequestData[] memory list = new ERC2771Forwarder.ForwardRequestData[](1);
        list[0] = _signed(_key(agent), _payFrom(agent, 1e6));
        _do(0, abi.encodeCall(IActions.restrictPayees, (uint32(agent), true)));
        vm.startPrank(address(0xBAD));
        try forwarder.executeBatch(list, payable(address(0xBAD))) {} catch {}
        try forwarder.executeBatch(list, payable(address(0))) {} catch {}
        try forwarder.execute(list[0]) {} catch {}
        vm.stopPrank();
        assertEq(forwarder.nonces(list[0].from), 0);
        _do(0, abi.encodeCall(IActions.restrictPayees, (uint32(agent), false)));
        forwarder.executeBatch(list, payable(address(0)));
        assertEq(usd.balanceOf(SHOP), 1e6);
    }

    function test_an_empty_request_cancels_another() public {
        ERC2771Forwarder.ForwardRequestData memory r = _signed(_key(agent), _payFrom(agent, 1e6));
        forwarder.execute(_signed(_key(agent), abi.encodeCall(vault.multicall, (new bytes[](0)))));
        _refused(r);
    }

    function test_unknown_calls_and_values_that_do_not_fit_are_refused() public {
        address root = _account(_key(0));
        bytes[3] memory bad = [
            abi.encodeWithSignature("transferOwnership(address)", SHOP),
            bytes(hex"aabb"),
            abi.encodeWithSelector(Leash.pay.selector, 0, SHOP, uint256(type(uint80).max) + 1 + 1e6)
        ];
        for (uint256 i; i < 3; ++i) {
            vm.prank(root);
            (bool ok,) = address(vault).call(bad[i]);
            assertFalse(ok);
        }
    }

    function test_new_keys_replace_old_ones() public {
        Key memory fresh = Key(false, 4242);
        _do(0, abi.encodeCall(IActions.setAuthority, (uint32(agent), _id(fresh))));
        assertEq(vault.node(agent).authority, _account(fresh));
        _fails(agent, _pay(SHOP, 1e6), abi.encodeWithSelector(Leash.OtherAuthority.selector, agent));
        keys[address(vault)][agent] = fresh;
        _do(agent, _pay(SHOP, 1e6));
        // the root can move to a new key as well, but only to a post-quantum one
        bytes memory action = abi.encodeCall(IActions.setAuthority, (0, _id(Key(true, 7))));
        _fails(0, action, abi.encodeWithSelector(Leash.PostQuantumOnly.selector));
        _do(0, abi.encodeCall(IActions.setAuthority, (0, _id(fresh))));
        _fails(0, _pay(SHOP, 1e6), abi.encodeWithSelector(Leash.OtherAuthority.selector, 0));
        keys[address(vault)][0] = fresh;
        _do(0, _pay(SHOP, 1e6));
    }

    function test_a_vault_for_post_quantum_keys_only() public {
        Leash.Settings memory s = _settings();
        s.pqOnly = true;
        vault = _create(s);
        bytes memory no = abi.encodeWithSelector(Leash.PostQuantumOnly.selector);
        _fails(0, _addNodeAction(0, 1, 0, 1, Key(true, 5), 0), no);
        _fails(0, abi.encodeCall(IActions.addNode, (0, 0, 1, 0, 1, address(new SmartAccount()), 0)), no);
        _do(0, _addNodeAction(0, 1, 0, 1, Key(false, 5), 0));
    }

    // ---------------------------------------------------------------- keys

    function test_signers() public {
        bytes memory key = _publicKey(9);
        address signer = signers.create(key);
        assertEq(signers.create(key), signer, "creating it again changes nothing");
        assertEq(signers.addressOf(key), signer);
        assertTrue(signers.isPostQuantum(signer));
        assertFalse(signers.isPostQuantum(address(this)));
        bytes32 hash = keccak256("something");
        assertEq(IERC1271(signer).isValidSignature(hash, _sign(Key(false, 9), hash)), IERC1271.isValidSignature.selector);
        assertEq(IERC1271(signer).isValidSignature(~hash, _sign(Key(false, 9), hash)), bytes4(0xffffffff));
        for (uint256 i; i < 3; ++i) {
            vm.expectRevert(Signers.UnknownAlgorithm.selector);
            signers.create(new bytes([0, 33, 1953][i]));
        }
    }

    function test_slh_dsa() public {
        vm.etch(0x786C617965720000000000000000000000000101, address(new FakeSlhDsa()).code);
        bytes memory key = abi.encode(uint256(5));
        address signer = signers.create(key);
        bytes32 hash = keccak256("something");
        bytes memory signature =
            abi.encodePacked(sha256(abi.encodePacked(key, _statement("leash", 4, abi.encode(hash)))), new bytes(7856 - 32));
        assertEq(IERC1271(signer).isValidSignature(hash, signature), IERC1271.isValidSignature.selector);
        signature[0] ^= 0x01;
        assertEq(IERC1271(signer).isValidSignature(hash, signature), bytes4(0xffffffff));
    }

    /// @dev The precompile takes messages of any length. Somebody lets the key sign a longer text that ends in 32 bytes of his choice.
    function test_a_signature_over_a_longer_message_does_not_count() public {
        bytes32 hash = keccak256("something");
        bytes memory text = "Sign in to forum.example. Challenge: ";
        bytes32 m = _statement("leash", 4, abi.encode(hash));
        bytes memory key = _publicKey(9);
        bytes memory signature = abi.encodePacked(sha256(abi.encodePacked(key, text, m)), new bytes(3309 - 32), text);
        (, bytes memory answer) = PRECOMPILE.call(abi.encodePacked(key, signature, m));
        assertEq(abi.decode(answer, (uint256)), 1, "the precompile accepts it");
        assertEq(IERC1271(signers.create(key)).isValidSignature(hash, signature), bytes4(0xffffffff));
    }

    /// @dev Another account can run the same code, through a proxy or EIP-7702. It has no key and no members there.
    function test_the_code_of_signers_accepts_nothing_in_other_accounts() public {
        bytes[] memory members = new bytes[](1);
        members[0] = abi.encodePacked(_authority(Key(false, 31)));
        address other = Clones.clone(signers.createGroup(members, 1));
        bytes32 hash = keccak256("something");
        assertEq(IERC1271(other).isValidSignature(hash, abi.encode(new bytes[](0), new bytes[](0))), bytes4(0xffffffff));
        other = Clones.clone(_authority(Key(false, 31)));
        bytes memory signature = bytes.concat(_publicKey(666), _sign(Key(false, 666), hash));
        assertEq(IERC1271(other).isValidSignature(hash, signature), bytes4(0xffffffff));
    }

    /// @dev The owner has two post-quantum keys and a classical one on a phone, and any two of them have to sign.
    function test_an_owner_with_several_keys() public {
        Key[3] memory all = [Key(false, 11), Key(false, 12), Key(true, 13)];
        bytes[] memory members = new bytes[](3);
        for (uint256 i; i < 3; ++i) {
            members[i] = abi.encodePacked(_authority(all[i]));
        }
        address group = signers.createGroup(members, 2);
        assertTrue(signers.isPostQuantum(group));
        vault = Leash(factory.create(_settings(), group, "several"));
        _fund(10e6);
        ERC2771Forwarder.ForwardRequestData memory r =
            ERC2771Forwarder.ForwardRequestData(group, address(vault), 0, GAS, uint48(block.timestamp), _payFrom(0, 1e6), "");
        bytes32 hash = _digest(r);
        r.signature = _together(members, all, hash, 2, 2);
        _refused(r); // only the phone
        r.signature = _together(members, all, ~hash, 0, 2);
        _refused(r); // two, but for something else
        r.signature = _together(members, all, hash, 0, 2);
        forwarder.execute(r);
        assertEq(usd.balanceOf(SHOP), 1e6);
        // one of three is not enough to be called post-quantum, because it could be the phone
        group = signers.createGroup(members, 1);
        vm.expectRevert(Leash.PostQuantumOnly.selector);
        factory.create(_settings(), group, "several");
    }

    function _together(bytes[] memory members, Key[3] memory all, bytes32 hash, uint256 i, uint256 j)
        private
        pure
        returns (bytes memory)
    {
        uint256 n = i == j ? 1 : 2;
        (bytes[] memory who, bytes[] memory signatures) = (new bytes[](n), new bytes[](n));
        (who[0], signatures[0]) = (members[i], _sign(all[i], hash));
        if (n == 2) (who[1], signatures[1]) = (members[j], _sign(all[j], hash));
        return abi.encode(who, signatures);
    }

    /// @dev The address of a group says who its members are, whoever creates it and in whatever order groups are made.
    function test_a_group_has_one_address() public {
        bytes[] memory members = new bytes[](2);
        (members[0], members[1]) = (abi.encodePacked(signers.addressOf(_publicKey(21))), abi.encodePacked(vm.addr(22)));
        uint256 before = vm.snapshotState();
        address group = signers.createGroup(members, 2);
        assertEq(signers.createGroup(members, 2), group, "creating it again changes nothing");
        assertFalse(signers.isPostQuantum(group), "its first member does not exist yet");
        signers.create(_publicKey(21));
        assertFalse(signers.isPostQuantum(group));
        assertEq(signers.createGroup(members, 2), group);
        assertTrue(signers.isPostQuantum(group), "now it does");
        vm.revertToState(before);
        // somebody else is faster with another group
        bytes[] memory others = new bytes[](1);
        others[0] = abi.encodePacked(address(0xBAD));
        assertTrue(signers.createGroup(others, 1) != group);
        assertTrue(signers.createGroup(members, 1) != group);
        assertEq(signers.createGroup(members, 2), group);
    }

    /// @dev A member with more than 20 bytes is a key and the contract that checks it (ERC-7913). It is no account of a
    /// post-quantum key, whatever its first 20 bytes are.
    function test_a_member_that_is_not_an_account_counts_as_classical() public {
        bytes[] memory members = new bytes[](1);
        members[0] = abi.encodePacked(_authority(Key(false, 31)));
        assertTrue(signers.isPostQuantum(signers.createGroup(members, 1)));
        members[0] = abi.encodePacked(_authority(Key(false, 31)), uint8(1));
        assertFalse(signers.isPostQuantum(signers.createGroup(members, 1)));
    }

    /// @dev A node can be made with the authority 0, and a node that does not exist has it too.
    function test_nobody_acts_for_the_authority_0() public {
        uint256 v = vault.size();
        _do(0, abi.encodeCall(IActions.addNode, (0, 0, 1e6, 0, uint32(block.timestamp + 1 days), address(0), 0)));
        vm.startPrank(address(0));
        vm.expectRevert(abi.encodeWithSelector(Leash.OtherAuthority.selector, v));
        vault.pay(uint32(v), SHOP, 1);
        vm.expectRevert(abi.encodeWithSelector(Leash.NoSuchNode.selector, v + 1));
        vault.pay(uint32(v + 1), SHOP, 1);
    }

    // ---------------------------------------------------------------- one signature for many agents

    /// @dev `n` agents that share one key, as the agents of one program do.
    function _agentsWithSameKey(uint256 n) private returns (Key memory k, uint256 first) {
        k = Key(false, 777);
        first = vault.size();
        for (uint256 i; i < n; ++i) {
            _do(0, _addNodeAction(0, 10e6, 0, block.timestamp + 30 days, k, bytes32(first + i)));
            keys[address(vault)][first + i] = k;
        }
    }

    /// forge-config: default.fuzz.runs = 24
    function testFuzz_one_signature_for_many_agents(uint256 n) public {
        n = bound(n, 1, 20);
        (Key memory k, uint256 first) = _agentsWithSameKey(n);
        bytes[] memory calls = new bytes[](n);
        uint256 total;
        for (uint256 i; i < n; ++i) {
            calls[i] = _payFrom(first + i, i + 1);
            total += i + 1;
        }
        ERC2771Forwarder.ForwardRequestData memory r = _signed(k, abi.encodeCall(Leash.tryMulticall, (GAS_EACH / 8, calls)));
        forwarder.execute(r);
        assertEq(usd.balanceOf(SHOP), total);
        for (uint256 i; i < n; ++i) {
            assertEq(vault.available(first + i), 10e6 - i - 1);
        }
    }

    function test_a_call_that_fails_does_not_stop_the_others() public {
        (Key memory k, uint256 first) = _agentsWithSameKey(3);
        bytes[] memory calls = new bytes[](5);
        calls[0] = _payFrom(first, 1e6);
        calls[1] = abi.encodeCall(vault.multicall, (_two(_payFrom(first + 1, 9e6), _payFrom(first + 1, 2e6)))); // more than it may
        calls[2] = _payFrom(first + 2, 4e6);
        calls[3] = _payFrom(agent, 1e6); // the node of somebody else
        calls[4] = "unknown"; // fails without a reason
        ERC2771Forwarder.ForwardRequestData memory r = _signed(k, abi.encodeCall(Leash.tryMulticall, (GAS_EACH / 2, calls)));
        vm.expectEmit();
        emit Leash.Skipped(1, Leash.OverCap.selector);
        vm.expectEmit();
        emit Leash.Skipped(3, Leash.OtherAuthority.selector);
        vm.expectEmit();
        emit Leash.Skipped(4, 0);
        forwarder.execute(r);
        assertEq(usd.balanceOf(SHOP), 5e6);
        assertEq(vault.node(first + 1).status.used, 0, "nothing of it stays");
    }

    /// @dev The first call gives the node to another key. What the old key signed for it no longer counts, not even under the
    /// same signature.
    function test_a_new_key_counts_at_once() public {
        Key memory k = _key(0);
        _do(0, abi.encodeCall(IActions.setAuthority, (uint32(agent), _id(k))));
        bytes[] memory calls =
            _two(abi.encodeCall(Leash.setAuthority, (0, uint32(agent), _id(Key(false, 5)))), _payFrom(agent, 1e6));
        vm.expectEmit();
        emit Leash.Skipped(1, Leash.OtherAuthority.selector);
        forwarder.execute(_signed(k, abi.encodeCall(Leash.tryMulticall, (GAS_EACH, calls))));
        assertEq(usd.balanceOf(SHOP), 0);
    }

    /// @dev However much gas a transaction has, it either fails as a whole or gives every call as much as `gasEach` says.
    /// `gasEach` is as small as possible here, for calls straight from the account and for signed requests.
    function test_too_little_gas_skips_nothing() public {
        (Key memory k, uint256 first) = _agentsWithSameKey(2);
        bytes[] memory many = new bytes[](8);
        for (uint160 i; i < 8; ++i) {
            many[i] = abi.encodeCall(Leash.pay, (uint32(first + 1), i == 0 ? SHOP : address(0xbeef00 + i), 1e5));
        }
        bytes[] memory calls = _two(_payFrom(first, 1e6), abi.encodeCall(vault.multicall, (many)));
        uint256 all = 1.1e6; // what the shop gets if nothing is skipped
        for (uint256 way; way < 2; ++way) {
            bool signed = way == 1;
            (uint256 tooLittle, uint256 enough) = (20_000, 1_000_000);
            while (enough - tooLittle > 1) {
                uint256 middle = (tooLittle + enough) / 2;
                uint256 snapshot = vm.snapshotState();
                _try(k, abi.encodeCall(Leash.tryMulticall, (middle, calls)), signed, 5_000_000);
                if (usd.balanceOf(SHOP) == all) enough = middle;
                else tooLittle = middle;
                vm.revertToState(snapshot);
            }
            (uint256 fails, uint256 works) = (0, 0);
            for (uint256 gas_ = 100_000; gas_ < 1_700_000; gas_ += 1499) {
                uint256 snapshot = vm.snapshotState();
                bool ok = _try(k, abi.encodeCall(Leash.tryMulticall, (enough, calls)), signed, gas_);
                assertEq(usd.balanceOf(SHOP), ok ? all : 0);
                if (ok) ++works;
                else ++fails;
                vm.revertToState(snapshot);
            }
            assertGt(fails, 100);
            assertGt(works, 100);
            // also with the smallest amount that is enough at all
            (tooLittle, works) = (100_000, 1_700_000);
            while (works - tooLittle > 1) {
                uint256 middle = (tooLittle + works) / 2;
                uint256 snapshot = vm.snapshotState();
                bool ok = _try(k, abi.encodeCall(Leash.tryMulticall, (enough, calls)), signed, middle);
                assertEq(usd.balanceOf(SHOP), ok ? all : 0);
                if (ok) works = middle;
                else tooLittle = middle;
                vm.revertToState(snapshot);
            }
        }
    }

    /// @dev To copy a long call costs much more than the 1,000 gas of tolerance, so it has to happen before the gas is checked.
    function test_a_long_call_gets_its_gas_too() public {
        _agentsWithSameKey(1);
        (uint256 tooLittle, uint256 enough) = (20_000, 1_000_000);
        while (enough - tooLittle > 1) {
            uint256 middle = (tooLittle + enough) / 2;
            (, bool paid) = this.payWithALongCall(middle, 5_000_000);
            if (paid) enough = middle;
            else tooLittle = middle;
        }
        uint256 works;
        for (uint256 gas_ = 200_000; gas_ < 900_000; gas_ += 211) {
            (bool ok, bool paid) = this.payWithALongCall(enough, gas_);
            assertEq(paid, ok, "skipped for lack of gas");
            if (ok) ++works;
        }
        assertGt(works, 100);
    }

    /// @dev In a call of its own, so that its memory is given back.
    function payWithALongCall(uint256 gasEach, uint256 gas_) external returns (bool ok, bool paid) {
        uint256 first = vault.size() - 1;
        bytes[] memory many = new bytes[](8);
        for (uint160 i; i < 8; ++i) {
            many[i] = abi.encodeCall(Leash.pay, (uint32(first), i == 0 ? SHOP : address(0xbeef00 + i), 1e5));
        }
        bytes[] memory calls = _one(bytes.concat(abi.encodeCall(vault.multicall, (many)), new bytes(20_000)));
        uint256 snapshot = vm.snapshotState();
        ok = _try(_key(first), abi.encodeCall(Leash.tryMulticall, (gasEach, calls)), false, gas_);
        paid = usd.balanceOf(SHOP) != 0;
        vm.revertToState(snapshot);
    }

    function _try(Key memory k, bytes memory data, bool signed, uint256 gas_) private returns (bool ok) {
        if (signed) {
            ERC2771Forwarder.ForwardRequestData memory r = _signed(k, data);
            r.gas = 1_300_000;
            r.signature = _sign(k, _digest(r));
            data = abi.encodeCall(forwarder.execute, (r));
        }
        address to = signed ? address(forwarder) : address(vault);
        vm.prank(_account(k));
        (ok,) = to.call{gas: gas_}(data);
    }

    /// @dev Two agents share the budget of a team. One of them takes all of it, sends the request of the other, and gives it back.
    /// The request must not be used up by that.
    function test_a_list_of_which_nothing_succeeds_is_not_used_up() public {
        uint256 team = _addNode(0, 0, 50e6, 0);
        uint256 bad = _addNode(team, team, 50e6, 0);
        uint256 good = _addNode(team, team, 50e6, 0);
        bytes[] memory calls = _two(_payFrom(good, 5e6), _payFrom(good, 6e6));
        ERC2771Forwarder.ForwardRequestData memory r =
            _signed(_key(good), abi.encodeCall(Leash.tryMulticall, (GAS_EACH / 2, calls)));
        bytes32 id =
            _do(bad, abi.encodeCall(IActions.reserveStream, (address(this), 50e6, uint40(block.timestamp + 1 days), 1, 0, 0)));
        vm.expectRevert(Errors.FailedCall.selector);
        forwarder.execute(r);
        vault.release(id);
        forwarder.execute(r);
        assertEq(usd.balanceOf(SHOP), 11e6);
    }

    /// @dev The owner removes a worthless token, and signs the order to stop an agent right after it. The token sends that order
    /// from inside the first call, while the vault is locked.
    function test_nothing_is_used_up_while_the_vault_is_busy() public {
        BusyToken token = new BusyToken(forwarder);
        ERC2771Forwarder.ForwardRequestData memory first =
            _signed(_key(0), abi.encodeCall(Leash.withdrawOtherToken, (IERC20(address(token)), SHOP, 1)));
        uint256 snapshot = vm.snapshotState();
        forwarder.execute(first);
        // reading works also while the vault is locked, so one of the two calls would succeed
        bytes[] memory calls = _two(abi.encodeCall(Leash.stopNode, (0, uint32(agent))), abi.encodeCall(vault.size, ()));
        ERC2771Forwarder.ForwardRequestData memory second =
            _signed(_key(0), abi.encodeCall(Leash.tryMulticall, (GAS_EACH, calls)));
        vm.revertToState(snapshot);
        token.load(second);
        forwarder.execute(first);
        assertTrue(token.tried());
        assertFalse(vault.node(agent).status.stopped);
        forwarder.execute(second);
        assertTrue(vault.node(agent).status.stopped);
    }

    function test_a_token_with_a_long_reason_stops_nothing_else() public {
        LongReasonToken token = new LongReasonToken();
        bytes[] memory calls = _two(abi.encodeCall(Leash.withdrawOtherToken, (IERC20(address(token)), SHOP, 1)), _payFrom(0, 1e6));
        ERC2771Forwarder.ForwardRequestData memory r = _signed(_key(0), abi.encodeCall(Leash.tryMulticall, (GAS_EACH, calls)));
        vm.expectEmit();
        emit Leash.Skipped(0, 0);
        forwarder.execute{gas: 2 * GAS_EACH + 300_000}(r); // not much more than two calls may use
        assertEq(usd.balanceOf(SHOP), 1e6);
    }

    /// @dev The owner makes a node and says in the same request whom it may pay. If somebody else adds a node first, the restriction
    /// would be on that one.
    function test_a_signed_number_of_a_new_node() public {
        uint256 v = vault.size();
        Key memory fresh = Key(false, 4711);
        bytes[] memory calls = _two(
            abi.encodeCall(Leash.addNode, (0, 0, uint32(v), 40e6, 0, uint32(block.timestamp + 1 days), _authority(fresh), 0)),
            abi.encodeCall(Leash.restrictPayees, (0, uint32(v), true))
        );
        ERC2771Forwarder.ForwardRequestData memory r = _signed(_key(0), abi.encodeCall(vault.multicall, (calls)));
        uint256 snapshot = vm.snapshotState();
        _addNode(agent, agent, 0, 0);
        vm.expectRevert(Errors.FailedCall.selector);
        forwarder.execute(r);
        vm.prank(_account(_key(0)));
        vm.expectRevert(abi.encodeWithSelector(Leash.OtherNumber.selector, v + 1));
        vault.multicall(calls);
        vm.revertToState(snapshot);
        forwarder.execute(r);
        assertTrue(vault.node(v).status.restricted);
        assertEq(vault.node(v).authority, _account(fresh));
    }

    /// @dev Without an address for refunds a batch does all or nothing. With one it skips requests that are not valid any more.
    function test_a_batch_skips_only_what_is_not_valid_any_more() public {
        uint256[3] memory who = [agent, _addNode(0, 0, 1e6, 0), classic];
        ERC2771Forwarder.ForwardRequestData[] memory list = new ERC2771Forwarder.ForwardRequestData[](3);
        for (uint256 i; i < 3; ++i) {
            list[i] = _signed(_key(who[i]), _payFrom(who[i], 1e6));
        }
        uint256 snapshot = vm.snapshotState();
        vm.prank(address(0xBAD));
        forwarder.execute(list[1]); // somebody sends the second one alone
        vm.expectRevert();
        forwarder.executeBatch(list, payable(address(0)));
        forwarder.executeBatch(list, payable(address(this)));
        assertEq(usd.balanceOf(SHOP), 3e6);
        vm.revertToState(snapshot);
        // one that is valid, but whose call fails, must neither be used up nor be skipped without a word
        _do(0, abi.encodeCall(IActions.setLimits, (uint32(who[1]), 0, 0, uint32(block.timestamp + 1 days))));
        vm.expectRevert(Errors.FailedCall.selector);
        forwarder.executeBatch(list, payable(address(this)));
        assertEq(usd.balanceOf(SHOP), 0);
    }

    /// @dev Wallets look for the smallest amount of gas with which a transaction succeeds. At that amount nothing may be missing.
    function test_a_batch_with_too_little_gas_fails_as_a_whole() public {
        // the third one belongs to a group in a group, so its check has several levels of calls
        address[3] memory costly;
        costly[0] = address(new CostlyAccount());
        for (uint256 i = 1; i < 3; ++i) {
            costly[i] = signers.createGroup(_one(abi.encodePacked(costly[i - 1])), 1);
        }
        uint256 v = vault.size();
        _do(0, abi.encodeCall(IActions.addNode, (0, 0, 1e6, 0, uint32(block.timestamp + 1 days), costly[2], 0)));
        ERC2771Forwarder.ForwardRequestData[] memory list = new ERC2771Forwarder.ForwardRequestData[](3);
        list[0] = _signed(_key(agent), _payFrom(agent, 1e6));
        list[1] = _signed(_key(classic), _payFrom(classic, 1e6));
        list[2] = _signed(Key(true, 1), _payFrom(v, 1e6));
        list[2].from = costly[2];
        list[2].signature = _sign(Key(true, 1), _digest(list[2]));
        for (uint256 i; i < 2; ++i) {
            list[2].signature = abi.encode(_one(abi.encodePacked(costly[i])), _one(list[2].signature));
        }
        bytes memory data = abi.encodeCall(forwarder.executeBatch, (list, payable(address(this))));
        uint256 works;
        for (uint256 gas_ = 100_000; gas_ < 4_000_000; gas_ += 9973) {
            uint256 snapshot = vm.snapshotState();
            (bool ok,) = address(forwarder).call{gas: gas_}(data);
            assertEq(usd.balanceOf(SHOP), ok ? 3e6 : 0);
            if (ok) ++works;
            vm.revertToState(snapshot);
        }
        assertGt(works, 50);
    }

    // ---------------------------------------------------------------- when the chain cannot check

    /// @dev X Layer's node software can switch the precompile off. A call to it then "succeeds" with no data.
    function test_without_the_precompile_every_signature_is_refused() public {
        ERC2771Forwarder.ForwardRequestData memory r = _signed(_key(agent), _payFrom(agent, 1e6));
        vm.etch(PRECOMPILE, "");
        _refused(r);
        vm.etch(PRECOMPILE, hex"60015f526001601ff3"); // answers with one byte instead of a word
        _refused(r);
        vm.etch(PRECOMPILE, hex"60025f5260205ff3"); // answers 2
        _refused(r);
        vm.etch(PRECOMPILE, hex"60015f5260405ff3"); // answers 1 and another word
        _refused(r);
    }
}
