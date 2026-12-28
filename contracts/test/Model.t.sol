// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Leash} from "../src/Leash.sol";
import {LeashTest} from "./support/LeashTest.sol";
import {BudgetModel} from "./support/BudgetModel.sol";

/// @dev One vault and its model.
contract Runner is BudgetModel {
    function step() external {
        require(msg.sender == address(this));
        _step();
    }

    function end() external {
        require(msg.sender == address(this));
        _end();
    }

    function go(uint256 s, Config calldata k, uint256 steps) external {
        vm.warp(1_800_000_000 + s % 1_000_000);
        seed = s;
        _start(k);
        for (uint256 i; i < steps; ++i) {
            try this.step() {}
            catch (bytes memory why) {
                emit log_named_uint("failed at step", i);
                assembly {
                    revert(add(why, 32), mload(why))
                }
            }
        }
        this.end();
    }

    function count(string calldata name) external view returns (uint256, uint256) {
        return (tally[name][0], tally[name][1]);
    }
}

/// @notice Long random runs against an independent model, at several sizes of amounts, trees and times. For a longer run, change
/// the number here.
/// forge-config: default.fuzz.runs = 24
contract ModelTest is LeashTest {
    string[] private names = [
        "recordDeposit",
        "withdraw",
        "emergencyWithdraw",
        "addNode",
        "setLimits",
        "stopNode",
        "stopWithSecret",
        "pay",
        "reserveOneTime",
        "reserveStream",
        "claim",
        "collect",
        "release (same epoch)",
        "release (later epoch)",
        "restrictPayees",
        "allowPayee"
    ];

    function _run(uint256 s, BudgetModel.Config memory k, uint256 steps) private returns (Runner r) {
        r = new Runner();
        r.go(s, k, steps);
    }

    function testFuzz_small(uint256 s) public {
        _run(s, BudgetModel.Config({unit: 20, funds: 60, maxNodes: 8, maxDepth: 4, period: 60, chain: false, far: false}), 150);
    }

    function testFuzz_scarce(uint256 s) public {
        _run(s, BudgetModel.Config({unit: 200, funds: 90, maxNodes: 10, maxDepth: 5, period: 300, chain: false, far: false}), 150);
    }

    function testFuzz_usual(uint256 s) public {
        _run(
            s,
            BudgetModel.Config({unit: 100e6, funds: 400e6, maxNodes: 12, maxDepth: 6, period: 1 days, chain: false, far: true}),
            150
        );
    }

    function testFuzz_largest_amounts(uint256 s) public {
        _run(
            s,
            BudgetModel.Config({
                unit: type(uint80).max,
                funds: type(uint112).max / 4,
                maxNodes: 10,
                maxDepth: 6,
                period: 1 days,
                chain: false,
                far: true
            }),
            150
        );
    }

    function testFuzz_largest_amounts_little_money(uint256 s) public {
        _run(
            s,
            BudgetModel.Config({
                unit: type(uint80).max,
                funds: uint256(type(uint80).max) * 2,
                maxNodes: 10,
                maxDepth: 6,
                period: 3600,
                chain: false,
                far: true
            }),
            150
        );
    }

    function testFuzz_deep(uint256 s) public {
        _run(
            s,
            BudgetModel.Config({unit: 1000, funds: 4000, maxNodes: 40, maxDepth: 32, period: 600, chain: true, far: false}),
            200
        );
    }

    function testFuzz_one_long_epoch(uint256 s) public {
        _run(
            s,
            BudgetModel.Config({
                unit: 500, funds: 5000, maxNodes: 14, maxDepth: 5, period: type(uint32).max, chain: false, far: false
            }),
            150
        );
    }

    function testFuzz_long_runs(uint256 s) public {
        _run(
            s,
            BudgetModel.Config({unit: 3000, funds: 9000, maxNodes: 16, maxDepth: 7, period: 1 hours, chain: false, far: true}),
            700
        );
    }

    /// @dev How often each request was accepted and refused in 100 runs, to see that the runs do reach everything.
    function test_tally() public {
        uint256[2][16] memory sums;
        uint256[5] memory because;
        for (uint256 i; i < 100; ++i) {
            Runner r = _run(
                uint256(keccak256(abi.encode("tally", i))),
                BudgetModel.Config({unit: 200, funds: 900, maxNodes: 12, maxDepth: 5, period: 300, chain: false, far: false}),
                150
            );
            because[0] += r.why_(Leash.NotActive.selector);
            because[1] += r.why_(Leash.NotEnoughFunds.selector);
            because[2] += r.why_(Leash.OverCap.selector);
            because[3] += r.why_(Leash.PayeeNotAllowed.selector);
            because[4] += r.why_(Leash.NothingToDo.selector);
            for (uint256 j; j < names.length; ++j) {
                (uint256 yes, uint256 no) = r.count(names[j]);
                sums[j][0] += yes;
                sums[j][1] += no;
            }
        }
        emit log_named_uint("pay refused: not active", because[0]);
        emit log_named_uint("pay refused: not enough funds", because[1]);
        emit log_named_uint("pay refused: over cap", because[2]);
        emit log_named_uint("pay refused: payee", because[3]);
        emit log_named_uint("pay refused: zero", because[4]);
        for (uint256 j; j < names.length; ++j) {
            emit log_string(string.concat(
                    names[j], ": ", vm.toString(sums[j][0]), " accepted, ", vm.toString(sums[j][1]), " refused"
                ));
        }
    }
}
