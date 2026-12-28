// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Test, stdError} from "forge-std/Test.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {FundsState, newFundsState} from "../src/FundsState.sol";
import {NodeState, newNodeState} from "../src/NodeState.sol";

/// @dev Several numbers share one word of storage. A change of one must not change the others.
contract StatesTest is Test {
    struct Fields {
        uint80 capLeft;
        uint80 floorLeft;
        uint32 epoch;
        bool stopped;
        bool restricted;
        uint32 expiry;
        uint32 parent;
    }

    function testFuzz_a_change_of_one_number_of_a_node_keeps_the_others(Fields memory f, Fields memory g, uint256 a, uint256 b)
        public
        pure
    {
        NodeState s = newNodeState(f.parent, f.expiry);
        _check(s, Fields(0, 0, 0, false, false, f.expiry, f.parent));
        s = s.withLeft(f.capLeft, f.floorLeft, f.epoch).withRestricted(f.restricted);
        if (f.stopped) s = s.withStopped();
        _check(s, f);

        s = s.withExpiry(g.expiry);
        f.expiry = g.expiry;
        _check(s, f);

        s = s.withRestricted(g.restricted);
        f.restricted = g.restricted;
        _check(s, f);

        s = s.withLeft(g.capLeft, g.floorLeft, g.epoch);
        (f.capLeft, f.floorLeft, f.epoch) = (g.capLeft, g.floorLeft, g.epoch);
        _check(s, f);

        a = bound(a, 0, f.capLeft);
        b = bound(b, 0, f.floorLeft);
        s = s.take(a, b);
        f.capLeft -= uint80(a);
        f.floorLeft -= uint80(b);
        _check(s, f);

        a = bound(a, 0, Math.min(f.capLeft, type(uint80).max - f.floorLeft));
        s = s.takeAtRoot(a);
        f.capLeft -= uint80(a);
        f.floorLeft += uint80(a);
        _check(s, f);

        s = s.withStopped();
        f.stopped = true;
        _check(s, f);
    }

    function _check(NodeState s, Fields memory f) private pure {
        assertTrue(s.exists(), "exists");
        assertEq(s.capLeft(), f.capLeft, "capLeft");
        assertEq(s.floorLeft(), f.floorLeft, "floorLeft");
        assertEq(s.epoch(), f.epoch % 2 ** 29, "epoch");
        assertEq(s.stopped(), f.stopped, "stopped");
        assertEq(s.restricted(), f.restricted, "restricted");
        assertEq(s.expiry(), f.expiry, "expiry");
        assertEq(s.parent(), f.parent, "parent");
    }

    function test_nothing_is_a_node_that_does_not_exist() public pure {
        NodeState none = NodeState.wrap(0);
        assertFalse(none.exists());
        assertEq(none.expiry(), 0, "so it is never active");
    }

    /// @dev A node can act until 2106 at the latest. All epochs until then are different in the bits that are stored.
    function test_epochs_do_not_repeat_while_a_node_can_act() public pure {
        assertLt(uint256(type(uint32).max) / 60, 2 ** 29);
    }

    function testFuzz_a_node_is_in_one_epoch(uint32 e, uint32 other) public pure {
        NodeState s = newNodeState(1, 1).withLeft(1, 1, e);
        assertTrue(s.isIn(e));
        assertEq(s.isIn(other), e % 2 ** 29 == other % 2 ** 29);
    }

    function test_a_number_that_does_not_fit_is_refused() public {
        this.makeNode(type(uint80).max, type(uint80).max);
        vm.expectRevert(stdError.assertionError);
        this.makeNode(2 ** 80, 0);
        vm.expectRevert(stdError.assertionError);
        this.makeNode(0, 2 ** 80);

        this.makeFunds(2 ** 111, 2 ** 111 - 1);
        vm.expectRevert(abi.encodeWithSelector(SafeCast.SafeCastOverflowedUintDowncast.selector, 112, 2 ** 112));
        this.makeFunds(2 ** 111, 2 ** 111);
    }

    function makeNode(uint256 capLeft, uint256 floorLeft) external pure returns (NodeState) {
        return newNodeState(0, 0).withLeft(capLeft, floorLeft, 0);
    }

    function makeFunds(uint256 free, uint256 spent) external pure returns (FundsState) {
        return newFundsState(free, spent, 0);
    }

    function testFuzz_the_money_is_found_again(uint112 free, uint112 spent, uint32 e, uint32 other) public pure {
        spent = uint112(bound(spent, 0, type(uint112).max - free));
        FundsState f = newFundsState(free, spent, e);
        assertEq(f.free(), free);
        assertEq(f.epoch(), e);
        assertEq(f.spentIn(e), spent);
        assertEq(f.spentIn(other), e == other ? spent : 0, "a new epoch starts with nothing");
    }
}
