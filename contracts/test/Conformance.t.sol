// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Bytes} from "@openzeppelin/contracts/utils/Bytes.sol";
import {Leash} from "../src/Leash.sol";
import {IActions} from "./support/IActions.sol";
import {LeashTest} from "./support/LeashTest.sol";

/// @notice The contract has to agree with the Lean specification, request by request.
/// @dev test/runs.txt is written by `lake exe runs`, which executes `Tree.step`, the function the theorems
/// are about. For every request the contract must accept or refuse as the specification does, and afterwards
/// every field of every node and reservation, the money, and what each node can still spend must be the same.
contract ConformanceTest is LeashTest {
    uint256 private constant NODE = 12;
    uint256 private constant RESERVATION = 6;

    struct Reader {
        bytes data;
        uint256 position;
    }

    struct Expected {
        uint256 size;
        uint256 free;
        uint256 funds;
        uint256 fundsEpoch;
        uint256 reservationCount;
        mapping(uint256 => uint256[NODE]) node;
        mapping(uint256 => uint256[RESERVATION]) reservation;
    }

    mapping(uint256 run => Expected) private expected;
    mapping(uint256 run => mapping(uint256 i => bytes32)) private ids;
    mapping(uint256 run => mapping(uint256 i => uint256)) private sizes; // of reservations, when they were made
    mapping(bytes4 => uint256) private refusals;
    uint256 private run;
    uint256 private accepted;
    uint256 private refused;

    function test_the_contract_answers_like_the_specification() public {
        string memory path = "test/runs.txt";
        _base();
        while (this.next(path)) {
            ++run;
        }
        vm.closeFile(path);
        assertGt(run, 0, "no runs");
        emit log_named_uint("runs", run);
        emit log_named_uint("accepted by both", accepted);
        emit log_named_uint("refused by both", refused);
        _report("  no such node", Leash.NoSuchNode.selector);
        _report("  not above", Leash.NotAbove.selector);
        _report("  not active", Leash.NotActive.selector);
        _report("  payee not allowed", Leash.PayeeNotAllowed.selector);
        _report("  over cap", Leash.OverCap.selector);
        _report("  not enough funds", Leash.NotEnoughFunds.selector);
        _report("  bad limits", Leash.BadLimits.selector);
        _report("  child floors too high", Leash.ChildFloorsTooHigh.selector);
        _report("  too deep", Leash.TooDeep.selector);
        _report("  post-quantum only", Leash.PostQuantumOnly.selector);
        _report("  nothing to do", Leash.NothingToDo.selector);
        _report("  too early", Leash.TooEarly.selector);
        _report("  too long", Leash.TooLong.selector);
        _report("  already expired", Leash.AlreadyExpired.selector);
        _report("  not collectable any more, or not in parts", bytes4(keccak256("Error(string)")));
    }

    /// @dev Every rule has to have refused something, otherwise the runs did not test it.
    function _report(string memory rule, bytes4 err) private {
        emit log_named_uint(rule, refusals[err]);
        assertGt(refusals[err], 0, rule);
    }

    /// @dev One run per call frame, so that memory is given back in between.
    function next(string calldata path) external returns (bool) {
        require(msg.sender == address(this));
        string memory line = vm.readLine(path);
        if (bytes(line).length == 0) return false;
        _run(Reader(vm.parseBytes(string.concat("0x", line)), 0));
        return true;
    }

    function _run(Reader memory r) private {
        Leash.Settings memory s = _settings();
        s.period = uint32(_next(r));
        s.maxDepth = uint8(_next(r));
        s.maxTerm = uint32(_next(r));
        s.cap = uint80(_next(r));
        s.expiry = uint32(_next(r));
        s.pqOnly = _next(r) == 1;
        vm.warp(_next(r));
        vault = _create(s);
        expected[run].size = 1;
        expected[run].node[0][2] = s.cap;
        expected[run].node[0][3] = s.cap;
        expected[run].node[0][7] = s.expiry;
        uint256 steps = _next(r);
        for (uint256 i; i < steps; ++i) {
            _stepOnce(r, i);
        }
        assertEq(r.position, r.data.length, "leftover data");
    }

    function _stepOnce(Reader memory r, uint256 i) private {
        vm.warp(_next(r));
        uint256[8] memory op;
        for (uint256 k; k < 8; ++k) {
            op[k] = _next(r);
        }
        bool ok = _next(r) == 1;
        string memory where = string.concat("run ", vm.toString(run), " step ", vm.toString(i), " op ", vm.toString(op[0]));
        (bool done, bytes memory err) = address(this).call(abi.encodeCall(this.perform, (op)));
        if (done != ok) emit log_named_bytes("revert data", err);
        assertEq(done, ok, where);
        if (!ok) {
            _requireKnownRefusal(op[0], err, where);
            ++refused;
            return;
        }
        ++accepted;
        _readChanges(r);
        _compare(r, where);
    }

    /// @dev Carry out one request of the specification on the contract.
    function perform(uint256[8] calldata op) external {
        require(msg.sender == address(this));
        uint256 kind = op[0];
        (uint256 a, uint256 b, uint256 c, uint256 d, uint256 e, uint256 f) = (op[1], op[2], op[3], op[4], op[5], op[6]);
        if (kind == 0) {
            _fund(a);
        } else if (kind == 1) {
            _do(0, abi.encodeCall(IActions.withdraw, (address(this), uint112(a))));
        } else if (kind == 2) {
            uint256 v = vault.size();
            Key memory k = Key(f == 1, _secret(v));
            _do(a, _addNodeAction(b, c, d, e, k, bytes32(v)));
            keys[address(vault)][v] = k;
        } else if (kind == 3) {
            _do(a, abi.encodeCall(IActions.setLimits, (uint32(b), uint80(c), uint80(d), uint32(e))));
        } else if (kind == 4) {
            Key memory k = Key(c == 1, _secret(b));
            _do(a, abi.encodeCall(IActions.setAuthority, (uint32(b), _id(k))));
            keys[address(vault)][b] = k;
        } else if (kind == 5) {
            _do(a, abi.encodeCall(IActions.restrictPayees, (uint32(b), c == 1)));
        } else if (kind == 6) {
            _do(a, abi.encodeCall(IActions.allowPayee, (uint32(b), _payee(c), d == 1)));
        } else if (kind == 7) {
            _do(a, abi.encodeCall(IActions.stopNode, (uint32(b))));
        } else if (kind == 8) {
            vault.stopWithSecret(a, a == 0 ? ROOT_STOP_SECRET : bytes32(a));
        } else if (kind == 9) {
            _do(a, _pay(_payee(b), c));
        } else if (kind == 10) {
            _reserve(a, _payee(b), c, d, e == 1);
        } else if (kind == 11) {
            _claim(a, b);
        } else if (kind == 12) {
            if (b == 1) vm.prank(address(uint160(expected[run].reservation[a][1] + 0xBEEF0000)));
            vault.release(ids[run][a]);
        } else {
            revert("unknown op");
        }
    }

    function _reserve(uint256 v, address payee, uint256 amount, uint256 expiry, bool oneTime) private {
        bytes32 id = vault.reservationId(v, bytes32(nextNonce));
        if (oneTime) {
            _do(v, abi.encodeCall(IActions.reserveOneTimePayment, (payee, uint80(amount), uint40(expiry), _paymentHash(id))));
        } else {
            // one chain, one unit of money per link
            bytes32 root = _leaf(id, 0, amount, _last(id, 0));
            _do(v, abi.encodeCall(IActions.reserveStream, (payee, 1, uint40(expiry), uint16(amount), 0, root)));
        }
        uint256 i = expected[run].reservationCount;
        ids[run][i] = id;
        sizes[run][i] = amount;
    }

    function _claim(uint256 i, uint256 q) private {
        bytes32 id = ids[run][i];
        Leash.Reservation memory r_ = vault.reservation(id);
        if (r_.kind == Leash.Kind.OneTime) {
            usd.transferWithAuthorization(address(vault), r_.payee, q, 0, r_.expiry, id, _oneTimeSignature(id, id));
            vault.release(id);
        } else {
            uint256 chainLength = sizes[run][i];
            uint256 k = r_.claimed + q;
            bytes32 x = k <= chainLength ? _link(id, 0, chainLength, _last(id, 0), k) : bytes32(0);
            assertEq(vault.claim(id, 0, k, x, new bytes32[](0)), q, "claimed amount");
        }
    }

    function _payee(uint256 m) private pure returns (address) {
        return address(uint160(0xBEEF0000 + m));
    }

    /// @dev A refusal has to come from one of the vault's rules, not from a mistake in this test. For a one-time payment, the token
    /// refuses.
    function _requireKnownRefusal(uint256 kind, bytes memory answer, string memory where) private {
        bytes4 err = bytes4(answer);
        bool known = kind == 11 && err == bytes4(keccak256("Error(string)")) || err == Leash.NoSuchNode.selector
            || err == Leash.NotAbove.selector || err == Leash.NotActive.selector || err == Leash.PayeeNotAllowed.selector
            || err == Leash.OverCap.selector || err == Leash.NotEnoughFunds.selector || err == Leash.BadLimits.selector
            || err == Leash.ChildFloorsTooHigh.selector || err == Leash.TooDeep.selector || err == Leash.PostQuantumOnly.selector
            || err == Leash.NothingToDo.selector || err == Leash.TooEarly.selector || err == Leash.BadLink.selector
            || err == Leash.NoSuchReservation.selector || err == Leash.TooLong.selector || err == Leash.AlreadyExpired.selector;
        if (!known) emit log_named_bytes32("unexpected error", err);
        assertTrue(known, where);
        if (err == Leash.NotActive.selector) {
            // It has to name the node that was stopped or has expired, and not one below it.
            uint256[NODE] memory n = expected[run].node[abi.decode(Bytes.slice(answer, 4), (uint256))];
            assertTrue(n[8] == 1 || n[7] <= block.timestamp, where);
        }
        ++refusals[err];
    }

    // ---------------------------------------------------------------- comparing states

    function _readChanges(Reader memory r) private {
        Expected storage m = expected[run];
        m.size = _next(r);
        m.free = _next(r);
        m.funds = _next(r);
        m.fundsEpoch = _next(r);
        m.reservationCount = _next(r);
        for (uint256 k = _next(r); k > 0; --k) {
            uint256 v = _next(r);
            for (uint256 j; j < NODE; ++j) {
                m.node[v][j] = _next(r);
            }
        }
        for (uint256 k = _next(r); k > 0; --k) {
            uint256 i = _next(r);
            for (uint256 j; j < RESERVATION; ++j) {
                m.reservation[i][j] = _next(r);
            }
        }
    }

    function _compare(Reader memory r, string memory where) private view {
        Expected storage m = expected[run];
        assertEq(vault.size(), m.size, where);
        Leash.Funds memory f = vault.funds();
        assertEq(f.free, m.free, where);
        assertEq(f.total, m.funds, where);
        assertEq(f.epoch, m.fundsEpoch, where);
        for (uint256 v; v < m.size; ++v) {
            uint256[NODE] memory want = m.node[v];
            Leash.Node memory n = vault.node(v);
            assertEq(n.status.parent, want[0], where);
            assertEq(n.status.depth, want[1], where);
            assertEq(n.limits.cap, want[2], where);
            assertEq(n.limits.floor, want[3], where);
            assertEq(n.limits.childFloors, want[4], where);
            assertEq(n.status.used, want[5], where);
            assertEq(n.status.epoch, want[6], where);
            assertEq(n.status.expiry, want[7], where);
            assertEq(n.status.stopped, want[8] == 1, where);
            assertEq(n.status.restricted, want[9] == 1, where);
            assertEq(n.status.classical, want[10] == 1, where);
            for (uint256 k = 1; k <= 4; ++k) {
                assertEq(vault.allowed(v, _payee(k)), want[11] >> k & 1 == 1, where);
            }
        }
        uint256 reserved;
        for (uint256 i; i < m.reservationCount; ++i) {
            uint256[RESERVATION] memory want = m.reservation[i];
            Leash.Reservation memory r_ = vault.reservation(ids[run][i]);
            assertEq(r_.node, want[0], where);
            assertEq(r_.payee, _payee(want[1]), where);
            assertEq(r_.epoch, want[2], where);
            assertEq(r_.left, want[3], where);
            assertEq(r_.expiry, want[4], where);
            assertEq(r_.kind == Leash.Kind.OneTime, want[5] == 1, where);
            reserved += r_.left;
        }
        assertEq(vault.reserved(), reserved, where);
        assertEq(usd.balanceOf(address(vault)), m.free + reserved, where);
        for (uint256 v; v < m.size; ++v) {
            assertEq(vault.available(v), _next(r), where);
        }
    }

    function _next(Reader memory r) private pure returns (uint256 w) {
        bytes memory data = r.data;
        uint256 position = r.position;
        require(position + 4 <= data.length, "run too short");
        assembly ("memory-safe") {
            w := shr(224, mload(add(add(data, 0x20), position)))
        }
        r.position = position + 4;
    }
}
