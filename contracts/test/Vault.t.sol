// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {Leash} from "../src/Leash.sol";
import {LeashFactory} from "../src/LeashFactory.sol";
import {IActions} from "./support/IActions.sol";
import {TestDollar} from "./support/TestDollar.sol";
import {LeashTest} from "./support/LeashTest.sol";

/// @dev A coin that calls the receiver before it moves the money, which is the worst moment for the vault.
contract HookDollar is TestDollar {
    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to.code.length != 0) HookReceiver(to).beforeMoney();
        super._update(from, to, value);
    }
}

contract HookReceiver {
    Leash private immutable vault;
    bool public tried;
    bool public worked;
    bytes public answer;

    constructor(Leash v) {
        vault = v;
    }

    function beforeMoney() external {
        tried = true;
        (worked, answer) = address(vault).call(abi.encodeCall(Leash.recordDeposit, ()));
    }
}

/// @dev A coin with a second address, as some real ones have: what is sent there moves the same balances.
contract TwoAddressDollar is TestDollar {
    SecondAddress public immutable second = new SecondAddress(this);

    function transferFor(address from, address to, uint256 value) external {
        require(msg.sender == address(second));
        _transfer(from, to, value);
    }
}

contract SecondAddress {
    TwoAddressDollar private immutable first;

    constructor(TwoAddressDollar f) {
        first = f;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        first.transferFor(msg.sender, to, value);
        return true;
    }
}

/// @notice Deposits and withdrawals, emergencies, and how vaults are made.
contract VaultTest is LeashTest {
    address private constant SHOP = address(0x5409);
    uint256 private agent;

    function setUp() public {
        vm.warp(1_800_000_000);
        _base();
        vault = _create(_settings());
        _fund(1000e6);
        agent = _addNode(0, 0, 50e6, 20e6);
    }

    // ---------------------------------------------------------------- the budget rule, by example

    function test_floors_are_safe_and_the_rest_is_shared() public {
        uint256 second = _addNode(0, 0, 100e6, 0);
        assertEq(vault.available(second), 80e6);
        assertEq(vault.available(agent), 50e6);
        _do(second, _pay(SHOP, 80e6));
        assertEq(vault.available(second), 0);
        assertEq(vault.available(agent), 20e6);
        _fails(agent, _pay(SHOP, 20e6 + 1), abi.encodeWithSelector(Leash.OverCap.selector, 0));
        _do(agent, _pay(SHOP, 20e6));
        assertEq(vault.node(0).status.used, 100e6);
        vm.warp(block.timestamp + 1 days);
        assertEq(vault.available(agent), 50e6);
    }

    /// @dev A payment inside the floor writes nothing above the payer.
    function test_a_payment_inside_the_floor_stays_below() public {
        uint256 before = vault.node(0).status.used;
        _do(agent, _pay(SHOP, 20e6));
        assertEq(vault.node(0).status.used, before);
        _do(agent, _pay(SHOP, 1));
        assertEq(vault.node(0).status.used, before + 1);
    }

    /// forge-config: default.fuzz.runs = 256
    function testFuzz_available_is_exact(uint80 cap, uint80 floor, uint80 a, uint80 b, bool deeper) public {
        cap = uint80(bound(cap, 1, 200e6));
        floor = uint80(bound(floor, 0, cap < 80e6 ? cap : 80e6));
        uint256 v = _addNode(0, 0, cap, floor);
        if (deeper) {
            uint256 below = bound(b, 1, 200e6);
            v = _addNode(v, v, below, bound(a, 0, floor < below ? floor : below));
        }
        a = uint80(bound(a, 0, vault.available(agent)));
        if (a != 0) _do(agent, _pay(SHOP, a));
        uint256 most = vault.available(v);
        uint256 snapshot = vm.snapshotState();
        assertFalse(_can(v, _pay(SHOP, most + 1)));
        vm.revertToState(snapshot);
        if (most != 0) _do(v, _pay(SHOP, most));
        assertEq(vault.available(v), 0);
    }

    function _limits(uint256 v, uint256 cap, uint256 floor) private view returns (bytes memory) {
        return abi.encodeCall(IActions.setLimits, (uint32(v), uint80(cap), uint80(floor), uint32(block.timestamp + 1 days)));
    }

    /// @dev Limits can be wrong in themselves, or the floors of the children can be higher than the new floor. The error says which, and
    /// names the node whose floor is too low.
    function test_the_error_says_what_is_wrong_with_limits() public {
        _addNode(agent, agent, 10e6, 8e6);
        bytes memory bad = abi.encodeWithSelector(Leash.BadLimits.selector);
        _fails(0, _limits(agent, 20e6, 20e6 + 1), bad);
        _fails(0, _limits(0, 100e6, 100e6 - 1), bad);
        bytes memory agentTooLow = abi.encodeWithSelector(Leash.ChildFloorsTooHigh.selector, agent);
        bytes memory rootTooLow = abi.encodeWithSelector(Leash.ChildFloorsTooHigh.selector, 0);
        _fails(0, _limits(agent, 50e6, 8e6 - 1), agentTooLow);
        _fails(agent, _addNodeAction(agent, 20e6, 12e6 + 1, block.timestamp + 1 days, Key(false, 77), "new"), agentTooLow);
        _fails(0, _limits(0, 20e6 - 1, 20e6 - 1), rootTooLow);
        _fails(0, _limits(agent, 200e6, 100e6 + 1), rootTooLow);
        // exactly as much as the children have is enough
        _do(0, _limits(agent, 50e6, 8e6));
        _do(0, _limits(0, 8e6, 8e6));
    }

    // ---------------------------------------------------------------- money

    function test_a_plain_transfer_is_a_deposit() public {
        assertEq(vault.recordDeposit(), 0);
        usd.mint(address(vault), 7);
        vm.prank(address(0xBAD));
        assertEq(vault.recordDeposit(), 7);
        assertEq(vault.funds().free, 1000e6 + 7);
    }

    function test_only_the_root_withdraws() public {
        bytes memory action = abi.encodeCall(IActions.withdraw, (SHOP, 1e6));
        _fails(agent, action, abi.encodeWithSelector(Leash.OtherAuthority.selector, 0));
        _fails(0, abi.encodeCall(IActions.withdraw, (SHOP, 1000e6 + 1)), abi.encodeWithSelector(Leash.NotEnoughFunds.selector));
        vault.stopWithSecret(0, ROOT_STOP_SECRET);
        vm.warp(block.timestamp + 1000 days);
        _do(0, abi.encodeCall(IActions.withdraw, (SHOP, 1000e6))); // stopped and expired, and it still works
        assertEq(usd.balanceOf(SHOP), 1000e6);
    }

    /// @dev An exact amount is refused as soon as an agent has paid one unit. Everything is never refused, also in a list.
    function test_the_root_can_withdraw_everything_although_an_agent_pays_first() public {
        bytes memory stop = abi.encodeCall(Leash.stopNode, (0, uint32(agent)));
        bytes[] memory exact = _two(stop, abi.encodeCall(Leash.withdraw, (SHOP, 1000e6)));
        bytes[] memory all = _two(stop, abi.encodeCall(Leash.withdraw, (SHOP, type(uint112).max)));
        _do(agent, _pay(address(0xBAD), 1));
        address root = _account(keys[address(vault)][0]);
        vm.expectRevert(Leash.NotEnoughFunds.selector);
        vm.prank(root);
        vault.multicall(exact);
        vm.prank(root);
        vm.expectEmit(address(vault));
        emit Leash.Withdrawn(SHOP, 1000e6 - 1);
        vault.multicall(all);
        assertEq(usd.balanceOf(SHOP), 1000e6 - 1);
        assertEq(vault.funds().free, 0);
        assertTrue(vault.node(agent).status.stopped);
    }

    function test_other_tokens_can_be_withdrawn_but_not_the_vaults_own() public {
        TestDollar other = new TestDollar();
        other.mint(address(vault), 9);
        bytes memory action = abi.encodeCall(IActions.withdrawOtherToken, (address(other), SHOP, 9));
        _fails(agent, action, abi.encodeWithSelector(Leash.OtherAuthority.selector, 0));
        _do(0, action);
        assertEq(other.balanceOf(SHOP), 9);
        action = abi.encodeCall(IActions.withdrawOtherToken, (address(usd), SHOP, 9));
        assertFalse(_can(0, action));
    }

    /// @dev Not even the owner can take back money that was reserved for a payee, also not through a second address of the token.
    function test_reserved_money_is_safe_from_the_root() public {
        TwoAddressDollar coin = new TwoAddressDollar();
        Leash.Settings memory s = _settings();
        s.token = IERC20(address(coin));
        vault = _create(s);
        coin.mint(address(vault), 100e6);
        vault.recordDeposit();
        _do(0, abi.encodeCall(IActions.reserveStream, (SHOP, 1e6, uint40(block.timestamp + 1 days), 60, 0, 0)));
        assertFalse(_can(0, abi.encodeCall(IActions.withdraw, (SHOP, 40e6 + 1))));
        assertFalse(_can(0, abi.encodeCall(IActions.withdrawOtherToken, (address(coin.second()), SHOP, 100e6))));
        assertEq(coin.balanceOf(address(vault)), 100e6);
    }

    /// @dev Otherwise somebody with a stolen key could lock the money for good, also where he may only pay trusted shops.
    function test_no_reservation_lasts_longer_than_the_owner_allows() public {
        Leash.Settings memory s = _settings();
        s.maxTerm = 30 days;
        vault = _create(s);
        _fund(100e6);
        uint40 last = uint40(block.timestamp + 30 days);
        bytes memory tooLong = abi.encodeWithSelector(Leash.TooLong.selector);
        _fails(0, abi.encodeCall(IActions.reserveStream, (SHOP, 1, last + 1, 1, 0, 0)), tooLong);
        _fails(0, abi.encodeCall(IActions.reserveOneTimePayment, (SHOP, 1, last + 1, 0)), tooLong);
        _do(0, abi.encodeCall(IActions.reserveStream, (SHOP, 1, last, 1, 0, 0)));
        _do(0, abi.encodeCall(IActions.reserveOneTimePayment, (SHOP, 1, last, 0)));
    }

    /// @dev Otherwise the money would be locked until somebody releases it, for a payment that nobody can ever collect.
    function test_no_reservation_has_expired_already_when_it_is_made() public {
        bytes memory no = abi.encodeWithSelector(Leash.AlreadyExpired.selector);
        uint40[3] memory past = [uint40(block.timestamp), uint40(block.timestamp - 1), 0];
        for (uint256 i; i < past.length; ++i) {
            _fails(agent, abi.encodeCall(IActions.reserveStream, (SHOP, 1, past[i], 1, 0, 0)), no);
            _fails(agent, abi.encodeCall(IActions.reserveOneTimePayment, (SHOP, 1, past[i], 0)), no);
        }
        _do(agent, abi.encodeCall(IActions.reserveStream, (SHOP, 1, uint40(block.timestamp + 1), 1, 0, 0)));
        _do(agent, abi.encodeCall(IActions.reserveOneTimePayment, (SHOP, 1, uint40(block.timestamp + 1), 0)));
    }

    function test_a_vault_that_reserves_nothing() public {
        Leash.Settings memory s = _settings();
        s.maxTerm = 0;
        vault = _create(s);
        _fund(100e6);
        bytes4[2] memory no = [Leash.AlreadyExpired.selector, Leash.TooLong.selector];
        for (uint256 i; i < no.length; ++i) {
            uint40 expiry = uint40(block.timestamp + i);
            _fails(0, abi.encodeCall(IActions.reserveStream, (SHOP, 1, expiry, 1, 0, 0)), abi.encodeWithSelector(no[i]));
            _fails(0, abi.encodeCall(IActions.reserveOneTimePayment, (SHOP, 1, expiry, 0)), abi.encodeWithSelector(no[i]));
        }
    }

    /// @dev Without the guard, the receiver would have its own payment counted as a deposit.
    function test_a_receiver_cannot_call_back_in() public {
        HookDollar hook = new HookDollar();
        Leash.Settings memory s = _settings();
        s.token = IERC20(address(hook));
        vault = _create(s);
        hook.mint(address(vault), 100e6);
        vault.recordDeposit();
        HookReceiver receiver = new HookReceiver(vault);
        _do(0, _pay(address(receiver), 40e6));
        assertTrue(receiver.tried());
        assertFalse(receiver.worked());
        assertEq(bytes4(receiver.answer()), ReentrancyGuardTransient.ReentrancyGuardReentrantCall.selector);
        assertEq(vault.funds().free, 60e6);
        assertEq(vault.recordDeposit(), 0);
    }

    // ---------------------------------------------------------------- emergencies

    function test_the_stop_secret_needs_no_signature() public {
        uint256 child = _addNode(agent, agent, 10e6, 10e6);
        vm.etch(PRECOMPILE, ""); // not even a working signature check
        vm.expectRevert(Leash.BadSecret.selector);
        vault.stopWithSecret(agent, "wrong");
        vm.expectRevert(abi.encodeWithSelector(Leash.NoSuchNode.selector, 99));
        vault.stopWithSecret(99, bytes32(agent));
        vault.stopWithSecret(agent, bytes32(agent));
        assertEq(vault.available(agent), 0);
        assertEq(vault.available(child), 0);
        vm.recordLogs();
        vault.stopWithSecret(agent, bytes32(agent)); // again: this is not an error, but it changes nothing
        assertEq(vm.getRecordedLogs().length, 0);
    }

    function test_the_stop_secret_can_be_replaced_from_above() public {
        bytes memory action = abi.encodeCall(IActions.setStopHash, (uint32(agent), _stopHash(0, "fresh")));
        _fails(agent, action, abi.encodeWithSelector(Leash.NotAbove.selector, agent, agent));
        _do(0, action);
        vm.expectRevert(Leash.BadSecret.selector);
        vault.stopWithSecret(agent, bytes32(agent));
        vault.stopWithSecret(agent, "fresh");
        _do(0, abi.encodeCall(IActions.setStopHash, (0, _rootStopHash("fresh root"))));
        vault.stopWithSecret(0, "fresh root");
    }

    /// @dev Neither when it is active nor later. Nodes above it can do all of this.
    function test_a_node_cannot_change_its_own_settings() public {
        bytes[5] memory actions = [
            abi.encodeCall(IActions.setLimits, (uint32(agent), 60e6, 20e6, uint32(block.timestamp + 1 days))),
            abi.encodeCall(IActions.setAuthority, (uint32(agent), _id(Key(false, 77)))),
            abi.encodeCall(IActions.setStopHash, (uint32(agent), _stopHash(0, "own"))),
            abi.encodeCall(IActions.restrictPayees, (uint32(agent), true)),
            abi.encodeCall(IActions.allowPayee, (uint32(agent), SHOP, true))
        ];
        for (uint256 i; i < actions.length; ++i) {
            _fails(agent, actions[i], abi.encodeWithSelector(Leash.NotAbove.selector, agent, agent));
        }
        vault.stopWithSecret(agent, bytes32(agent));
        for (uint256 i; i < actions.length; ++i) {
            _fails(agent, actions[i], abi.encodeWithSelector(Leash.NotAbove.selector, agent, agent));
        }
    }

    function test_a_stopped_node_cannot_change_the_nodes_below() public {
        uint256 child = _addNode(agent, agent, 10e6, 5e6);
        bytes[7] memory actions = [
            abi.encodeCall(IActions.setLimits, (uint32(child), 10e6, 0, uint32(block.timestamp + 1 days))),
            abi.encodeCall(IActions.setAuthority, (uint32(child), _id(Key(false, 77)))),
            abi.encodeCall(IActions.setStopHash, (uint32(child), _stopHash(agent, "fresh"))),
            abi.encodeCall(IActions.restrictPayees, (uint32(child), true)),
            abi.encodeCall(IActions.allowPayee, (uint32(child), SHOP, true)),
            abi.encodeCall(IActions.stopNode, (uint32(child))),
            _addNodeAction(agent, 1e6, 0, block.timestamp + 1 days, Key(false, 78), "new")
        ];
        uint256 snapshot = vm.snapshotState();
        for (uint256 i; i < actions.length; ++i) {
            assertTrue(_can(agent, actions[i]));
            vm.revertToState(snapshot);
        }
        vault.stopWithSecret(agent, bytes32(agent));
        for (uint256 i; i < actions.length; ++i) {
            _fails(agent, actions[i], abi.encodeWithSelector(Leash.NotActive.selector, agent));
        }
    }

    /// @dev Whoever reads the error has to look at the node that was stopped or has expired, and not at one below it.
    function test_the_error_names_the_node_that_is_not_active() public {
        uint256 child = _addNode(agent, agent, 10e6, 0);
        uint256 last = _addNode(child, child, 10e6, 0);
        bytes memory action = _addNodeAction(child, 1e6, 0, block.timestamp + 1 days, Key(false, 78), "new");
        bytes memory no = abi.encodeWithSelector(Leash.NotActive.selector, agent);
        uint256 snapshot = vm.snapshotState();
        for (uint256 i; i < 2; ++i) {
            if (i == 0) vault.stopWithSecret(agent, bytes32(agent));
            else _do(0, abi.encodeCall(IActions.setLimits, (uint32(agent), 50e6, 20e6, uint32(block.timestamp))));
            _fails(0, action, no);
            _fails(child, action, no);
            _fails(child, abi.encodeCall(IActions.restrictPayees, (uint32(last), true)), no);
            _fails(child, abi.encodeCall(IActions.stopNode, (uint32(last))), no);
            _fails(last, _pay(SHOP, 1), no);
            vm.revertToState(snapshot);
        }
    }

    /// @dev Everybody can read the hashes, and an agent chooses those of the nodes that it adds. If it could copy one and somebody then
    /// stopped its node with the secret that fits, everybody would know a secret that is worth much more.
    function test_a_copied_hash_does_not_fit_elsewhere() public {
        uint40 expiry = uint40(block.timestamp + 1 days);
        bytes32 payment = _paymentHash("payment secret");
        _do(agent, abi.encodeCall(IActions.reserveOneTimePayment, (SHOP, 1e6, expiry, payment)));
        bytes32[4] memory hashes = [vault.emergencyHash(), vault.node(0).stopHash, vault.node(agent).stopHash, payment];
        bytes32[4] memory secrets = [EMERGENCY_SECRET, ROOT_STOP_SECRET, bytes32(agent), "payment secret"];
        for (uint256 i; i < 4; ++i) {
            address key = _id(Key(true, 77));
            _do(agent, abi.encodeCall(IActions.addNode, (uint32(agent), 0, 1e6, 0, uint32(expiry), key, hashes[i])));
            uint256 child = vault.size() - 1;
            vm.expectRevert(Leash.BadSecret.selector);
            vault.stopWithSecret(child, secrets[i]);
        }
    }

    /// @dev The same with the hash of a node in another vault of the same owner, where the numbers of the nodes are the same.
    function test_a_hash_from_another_vault_does_not_fit() public {
        uint256 child = _addNode(agent, agent, 1e6, 0);
        bytes32 copied = vault.node(child).stopHash;
        vault.stopWithSecret(child, bytes32(child));
        vault = _create(_settings());
        assertEq(_addNode(0, 0, 50e6, 0), agent);
        address key = _id(Key(true, 77));
        _do(agent, abi.encodeCall(IActions.addNode, (uint32(agent), 0, 1e6, 0, uint32(block.timestamp + 1 days), key, copied)));
        assertEq(vault.size() - 1, child);
        vm.expectRevert(Leash.BadSecret.selector);
        vault.stopWithSecret(child, bytes32(child));
    }

    /// @dev A secret that was stored has to work for ever, also if the chain gets another id.
    function test_secrets_work_after_the_chain_id_changed() public {
        vm.chainId(block.chainid + 1);
        vault.stopWithSecret(agent, bytes32(agent));
        vault.stopWithSecret(0, ROOT_STOP_SECRET);
        vault.emergencyWithdraw(EMERGENCY_SECRET);
    }

    function test_emergency_withdrawal_without_any_working_key() public {
        bytes32 id = _do(agent, abi.encodeCall(IActions.reserveStream, (SHOP, 1e6, uint40(block.timestamp + 1), 5, 0, 0)));
        vm.etch(PRECOMPILE, "");
        vault.stopWithSecret(0, ROOT_STOP_SECRET);
        vm.expectRevert(Leash.BadSecret.selector);
        vault.emergencyWithdraw("wrong");
        vm.prank(address(0xBAD)); // whoever has the secret, the money goes to the emergency address
        vault.emergencyWithdraw(EMERGENCY_SECRET);
        assertEq(usd.balanceOf(EMERGENCY_ADDRESS), 995e6);
        assertEq(vault.reserved(), 5e6, "reservations stay with their payees");
        // what is released later can be withdrawn in the same way
        vm.warp(block.timestamp + 1);
        vault.release(id);
        vault.emergencyWithdraw(EMERGENCY_SECRET);
        assertEq(usd.balanceOf(EMERGENCY_ADDRESS), 1000e6);
        vault.emergencyWithdraw(EMERGENCY_SECRET);
    }

    function test_all_nodes_are_inactive_after_the_root_expires() public {
        vm.warp(block.timestamp + 366 days);
        _fails(agent, _pay(SHOP, 1), abi.encodeWithSelector(Leash.NotActive.selector, agent));
        _fails(0, _pay(SHOP, 1), abi.encodeWithSelector(Leash.NotActive.selector, 0));
        _do(0, abi.encodeCall(IActions.setLimits, (0, 100e6, 100e6, uint32(block.timestamp + 1 days))));
        _do(0, abi.encodeCall(IActions.setLimits, (uint32(agent), 50e6, 20e6, uint32(block.timestamp + 1 days))));
        _do(agent, _pay(SHOP, 1));
    }

    // ---------------------------------------------------------------- making vaults

    function test_the_address_of_a_vault_depends_on_all_settings() public {
        Leash.Settings memory s = _settings();
        address root = _authority(Key(false, ROOT));
        address id = root;
        address where = factory.predict(s, id, "salt");
        assertFalse(factory.isVault(where));
        assertEq(factory.create(s, root, "salt"), where);
        assertTrue(factory.isVault(where));
        vm.prank(address(0xBAD));
        assertEq(factory.create(s, root, "salt"), where, "creating it again changes nothing");

        assertTrue(factory.predict(s, id, "other") != where);
        s.emergencyAddress = address(0xBAD);
        assertTrue(factory.predict(s, id, "salt") != where);
        s = _settings();
        s.cap += 1;
        assertTrue(factory.predict(s, id, "salt") != where);
        assertTrue(factory.predict(_settings(), _id(Key(false, 1)), "salt") != where);

        Leash v = Leash(where);
        assertEq(address(v.token()), address(usd));
        assertEq(v.emergencyAddress(), EMERGENCY_ADDRESS);
        assertEq(v.node(0).authority, id);
        assertEq(address(v.signers()), address(signers));
        assertTrue(v.isTrustedForwarder(address(forwarder)));
        assertEq(v.size(), 1);
        assertEq(v.epoch(), block.timestamp / 1 days);
    }

    /// @dev The compiler warns about code that is too large, but these warnings are off because of the tests.
    function test_the_code_is_small_enough_for_the_chain() public view {
        assertLe(address(vault).code.length, 24_576);
        assertLe(address(factory).code.length, 24_576);
        assertLe(type(LeashFactory).creationCode.length, 49_152);
    }

    function test_invalid_settings_are_refused() public {
        address root = _authority(Key(false, ROOT));
        for (uint256 i; i < 7; ++i) {
            Leash.Settings memory s = _settings();
            if (i == 0) s.token = IERC20(address(0xBAD));
            if (i == 1) s.emergencyAddress = address(0);
            if (i == 2) s.period = 59;
            if (i == 3) s.maxDepth = 33;
            // the emergency withdrawal would not help
            if (i == 4) s.emergencyAddress = address(usd);
            if (i == 5) s.emergencyHash = 0;
            if (i == 6) s.emergencyHash = s.stopHash;
            vm.expectRevert(Leash.BadSettings.selector);
            factory.create(s, root, 0);
        }
        // whoever owns a vault has to withstand a quantum computer
        root = _authority(Key(true, 1));
        vm.expectRevert(Leash.PostQuantumOnly.selector);
        factory.create(_settings(), root, 0);
    }

    function test_reading_the_tree() public {
        _addNode(agent, agent, 10e6, 5e6);
        bytes[] memory questions = new bytes[](3);
        for (uint256 i; i < 3; ++i) {
            questions[i] = abi.encodeCall(vault.node, (i));
        }
        bytes[] memory answers = vault.multicall(questions);
        assertEq(abi.decode(answers[2], (Leash.Node)).status.parent, agent);
        assertEq(abi.decode(answers[1], (Leash.Node)).limits.childFloors, 5e6);
        assertEq(vault.available(99), 0);
    }
}
