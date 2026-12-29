// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Leash} from "../../src/Leash.sol";
import {LeashTest} from "./LeashTest.sol";

/// @dev An independent model of the budgets, written from a description of the rules and not from the contract. It stores only
/// what every node committed itself in every epoch, and recomputes everything else from scratch: a child counts for
/// max(floor, used), a stopped child until the epoch ends, and the root is limited by the money of the epoch. A request fits if
/// every node whose use goes up stays within its cap. No walk, no early end, no counter that is brought into a new epoch.
abstract contract BudgetModel is LeashTest {
    struct Config {
        uint256 unit; //     the size of amounts
        uint256 funds; //    the first deposit
        uint256 maxNodes;
        uint256 maxDepth;
        uint256 period;
        bool chain; //       mostly add nodes below the last one
        bool far; //         long times without activity
    }

    struct Res {
        bytes32 id;
        uint256 node;
        uint256 epoch;
        uint256 expiry;
        uint256 left;
        address payee;
        bool oneTime;
        bool collected;
        uint256 chainLength;
        uint256 price;
        uint256 claimed;
    }

    uint256 internal constant MAX80 = type(uint80).max;
    uint256 internal constant MAX32 = type(uint32).max;

    Config internal c;
    uint256 internal n;
    mapping(uint256 => uint256) internal parent;
    mapping(uint256 => uint256) internal depth;
    mapping(uint256 => uint256) internal cap;
    mapping(uint256 => uint256) internal floor;
    mapping(uint256 => uint256) internal expiry;
    mapping(uint256 => uint256) internal stopAt; // epoch + 1, or 0
    mapping(uint256 => bool) internal restricted;
    mapping(uint256 => mapping(address => bool)) internal ok;
    mapping(uint256 => mapping(uint256 => uint256)) internal own;
    mapping(uint256 => mapping(uint256 => uint256)) internal peak;
    uint256 internal free;
    uint256 internal donated;
    Res[] internal res;

    uint256 internal seed;
    uint256 internal ctr;
    uint256 internal salt;
    uint256 internal term; // the longest time that a reservation may last
    mapping(string => uint256[2]) internal tally;
    bool internal trace;

    // ---------------------------------------------------------------- setup

    function _start(Config memory c_) internal {
        _base();
        c = c_;
        Leash.Settings memory s = _settings();
        s.period = uint32(c_.period);
        s.maxDepth = uint8(c_.maxDepth);
        term = _min(type(uint32).max, 10 * c_.period);
        s.maxTerm = uint32(term);
        s.cap = uint80(c_.unit);
        s.expiry = uint32(MAX32);
        vault = _create(s);
        n = 1;
        cap[0] = floor[0] = c_.unit;
        expiry[0] = MAX32;
        if (c_.funds != 0) {
            _fund(c_.funds);
            free = c_.funds;
        }
        _peaks();
        _check("start");
    }

    function _auth(uint256 v) internal view returns (address) {
        return v == 0 ? _account(Key(false, ROOT)) : address(uint160(uint256(keccak256(abi.encode("authority", v)))));
    }

    function _payee(uint256 i) internal pure returns (address) {
        return address(uint160(0xBEEF0000 + i % 3));
    }

    // ---------------------------------------------------------------- the model

    function _e() internal view returns (uint256) {
        return block.timestamp / c.period;
    }

    function _max(uint256 a, uint256 b) internal pure returns (uint256) {
        return a > b ? a : b;
    }

    function _min(uint256 a, uint256 b) internal pure returns (uint256) {
        return a < b ? a : b;
    }

    function _sat(uint256 a, uint256 b) internal pure returns (uint256) {
        return a > b ? a - b : 0;
    }

    function _use(uint256 e) internal view returns (uint256[] memory u) {
        u = new uint256[](n);
        for (uint256 v = n; v > 0;) {
            --v;
            u[v] += own[v][e];
            if (v != 0 && (stopAt[v] == 0 || stopAt[v] == e + 1)) u[parent[v]] += _max(floor[v], u[v]);
        }
    }

    function _money(uint256 e) internal view returns (uint256 m) {
        m = free;
        for (uint256 v; v < n; ++v) {
            m += own[v][e];
        }
    }

    function _childFloors(uint256 p) internal view returns (uint256 s) {
        for (uint256 v = 1; v < n; ++v) {
            if (parent[v] == p && stopAt[v] == 0) s += floor[v];
        }
    }

    function _above(uint256 by, uint256 v) internal view returns (bool) {
        while (v != by && v != 0) {
            v = parent[v];
        }
        return v == by;
    }

    function _alive(uint256 v) internal view returns (bool) {
        while (true) {
            if (stopAt[v] != 0 || block.timestamp >= expiry[v]) return false;
            if (v == 0) return true;
            v = parent[v];
        }
        return false;
    }

    function _notStopped(uint256 v) internal view returns (bool) {
        while (true) {
            if (stopAt[v] != 0) return false;
            if (v == 0) return true;
            v = parent[v];
        }
        return false;
    }

    function _payeeOk(uint256 v, address payee) internal view returns (bool) {
        while (true) {
            if (restricted[v] && !ok[v][payee]) return false;
            if (v == 0) return true;
            v = parent[v];
        }
        return false;
    }

    /// @dev Every node on the way up whose use rises has to stay within its cap, and the root within the money of the epoch.
    function _fits(uint256[] memory a, uint256[] memory b, uint256 v, uint256 money) internal view returns (bool) {
        while (true) {
            if (b[v] > a[v] && b[v] > cap[v]) return false;
            if (v == 0) return b[0] <= a[0] || b[0] <= money;
            v = parent[v];
        }
        return false;
    }

    function _room() internal view returns (uint256[] memory room) {
        uint256 e = _e();
        uint256[] memory u = _use(e);
        room = new uint256[](n);
        room[0] = _sat(_min(cap[0], _money(e)), u[0]);
        for (uint256 v = 1; v < n; ++v) {
            room[v] = _min(_sat(cap[v], u[v]), _sat(floor[v], u[v]) + room[parent[v]]);
        }
        for (uint256 v; v < n; ++v) {
            // done in a second loop because children need the unlimited value of their parent
            room[v] = _min(room[v], type(uint256).max);
        }
    }

    function _modelAvailable(uint256 v) internal view returns (uint256) {
        return _alive(v) ? _min(free, _room()[v]) : 0;
    }

    function _peaks() internal {
        uint256 e = _e();
        for (uint256 v; v < n; ++v) {
            if (cap[v] > peak[v][e]) peak[v][e] = cap[v];
        }
    }

    // ---------------------------------------------------------------- comparing

    function _check(string memory where) internal view {
        uint256 e = _e();
        assertEq(vault.epoch(), e, where);
        assertEq(vault.size(), n, where);
        assertEq(vault.funds().free, free, where);
        uint256 left;
        uint256 owed;
        for (uint256 i; i < res.length; ++i) {
            Leash.Reservation memory r = vault.reservation(res[i].id);
            assertEq(r.left, res[i].left, where);
            left += res[i].left;
            if (!res[i].collected) owed += res[i].left;
        }
        assertEq(vault.reserved(), left, where);
        assertEq(usd.balanceOf(address(vault)), free + owed + donated, where); // property 6
        uint256[] memory u = _use(e);
        uint256[] memory room = _room();
        uint256[] memory below = new uint256[](n);
        for (uint256 v = n; v > 0;) {
            --v;
            below[v] += own[v][e];
            assertLe(below[v], peak[v][e], string.concat(where, ": cap")); // property 1
            if (v != 0) below[parent[v]] += below[v];
        }
        for (uint256 v; v < n; ++v) {
            Leash.Node memory x = vault.node(v);
            assertEq(x.limits.cap, cap[v], where);
            assertEq(x.limits.floor, floor[v], where);
            assertEq(x.limits.childFloors, _childFloors(v), string.concat(where, ": childFloors"));
            assertEq(x.status.stopped, stopAt[v] != 0, where);
            assertEq(x.status.expiry, expiry[v], where);
            assertEq(x.status.parent, parent[v], where);
            if (_notStopped(v) || x.status.epoch == e) {
                assertEq(x.status.epoch == e ? x.status.used : x.limits.childFloors, u[v], string.concat(where, ": used"));
            }
            bool alive = _alive(v);
            uint256 a = vault.available(v);
            assertEq(a, alive ? _min(free, room[v]) : 0, string.concat(where, ": available"));
            if (alive && v != 0) assertGe(a, _min(free, _sat(floor[v], u[v])), string.concat(where, ": floor")); // property 2
        }
    }

    // ---------------------------------------------------------------- random choices

    function _rnd() internal returns (uint256) {
        return uint256(keccak256(abi.encode(seed, ++ctr)));
    }

    function _upTo(uint256 k) internal returns (uint256) {
        return _rnd() % (k + 1);
    }

    function _oneIn(uint256 k) internal returns (bool) {
        return _rnd() % k == 0;
    }

    /// @dev Exactly what fits, one more, one less, a little, the largest possible value, or anything below.
    function _around(uint256 x, uint256 most) internal returns (uint256 y) {
        uint256 k = _upTo(11);
        if (k < 4) y = x;
        else if (k < 6) y = x + 1;
        else if (k < 7) y = x == 0 ? 0 : x - 1;
        else if (k < 8) y = _upTo(3);
        else if (k < 9 && _oneIn(3)) y = most;
        else y = _upTo(x);
        if (y > most) y = most;
    }

    function _live() internal returns (uint256 v) {
        for (uint256 i; i < 6; ++i) {
            v = _upTo(n - 1);
            if (_alive(v)) return v;
        }
    }

    function _someNode() internal returns (uint256) {
        return _oneIn(6) ? _upTo(n - 1) : _live();
    }

    function _entitled(uint256 v) internal returns (uint256 by) {
        if (_oneIn(10)) return _upTo(n - 1);
        if (_oneIn(2)) return 0;
        by = parent[v];
        while (by != 0 && _oneIn(3)) {
            by = parent[by];
        }
    }

    function _act(address who, bytes memory data) internal returns (bool done, bytes memory why) {
        vm.prank(who);
        (done, why) = address(vault).call(data);
    }

    function _same(string memory name, bool done, bool want, bytes memory why) internal {
        if (done != want) {
            emit log_named_string("differs", name);
            emit log_named_bytes("answer", why);
            emit log_named_uint("the contract accepts", done ? 1 : 0);
            emit log_named_uint("the model accepts", want ? 1 : 0);
        }
        assertEq(done, want, name);
        // a refusal has to be one of the vault's own errors: at least a selector, and never a panic or a failed cast
        if (!done) {
            bytes4 s = bytes4(why);
            if (why.length < 4 || s == bytes4(0x4e487b71) || s == bytes4(0x6dfcc650)) {
                emit log_named_bytes(string.concat("arithmetic in ", name), why);
                fail();
            }
        }
        ++tally[name][done ? 0 : 1];
        if (!done && keccak256(bytes(name)) == keccak256("pay")) ++why_[bytes4(why)];
    }

    mapping(bytes4 => uint256) public why_;

    // ---------------------------------------------------------------- requests

    function _doDeposit() internal {
        uint256 a = _oneIn(4) ? _around(c.unit / 4 + 1, c.unit) + 1 : _upTo(c.funds / 2) + 1;
        if (free + a > type(uint112).max / 2) return;
        usd.mint(address(vault), a);
        donated += a;
        if (_oneIn(4)) return; // recorded later
        _doRecord();
    }

    function _doRecord() internal {
        uint256 counted; // collected but not yet released: these still count as reserved
        for (uint256 i; i < res.length; ++i) {
            if (res[i].collected) counted += res[i].left;
        }
        uint256 want = _sat(donated, counted);
        vm.prank(address(0xABCD));
        assertEq(vault.recordDeposit(), want, "recordDeposit");
        free += want;
        donated -= want;
        ++tally["recordDeposit"][0];
    }

    function _doWithdraw() internal {
        uint256 a = _oneIn(8) ? _around(free, type(uint112).max) : _upTo(free / 8);
        bool all = a == type(uint112).max || _oneIn(30); // the largest number means everything
        (bool done, bytes memory why) =
            _act(_auth(0), abi.encodeCall(Leash.withdraw, (address(0xCAFE), all ? type(uint112).max : uint112(a))));
        _same("withdraw", done, all || a <= free, why);
        if (done) free = all ? 0 : free - a;
    }

    function _doEmergency() internal {
        (bool done, bytes memory why) = _act(address(0xABCD), abi.encodeCall(Leash.emergencyWithdraw, (EMERGENCY_SECRET)));
        _same("emergencyWithdraw", done, true, why);
        free = 0;
    }

    function _someExpiry() internal returns (uint256 x) {
        uint256 k = _upTo(11);
        if (k == 0) x = block.timestamp + _upTo(3 * c.period);
        else if (k == 1) x = (_e() + 1 + _upTo(2)) * c.period; // exactly at the end of an epoch
        else if (k == 2) x = MAX32;
        else x = block.timestamp + 1000 * c.period;
        if (x > MAX32) x = MAX32;
    }

    function _doAdd() internal {
        if (n >= c.maxNodes) return _doLimits();
        uint256 p = c.chain && !_oneIn(5) ? n - 1 : _someNode();
        uint256 by = _oneIn(10) ? _upTo(n - 1) : _oneIn(2) ? 0 : _oneIn(2) ? p : parent[p];
        uint256 rest = _sat(floor[p], _childFloors(p));
        uint256 f = _oneIn(3) ? 0 : _around(rest, MAX80);
        uint256 k = _oneIn(8) ? _around(f, MAX80) : _min(MAX80, f + _upTo(c.unit));
        uint256 x = _someExpiry();
        uint256 next = _oneIn(3) ? n : _oneIn(12) ? n + 1 : 0;
        (bool done, bytes memory why) = _act(
            _auth(by),
            abi.encodeCall(
                Leash.addNode,
                (uint32(by), uint32(p), uint32(next), uint80(k), uint80(f), uint32(x), _auth(n), _stopHash(p, bytes32(n)))
            )
        );
        bool want = _above(by, p) && _alive(p) && f <= k && f <= rest && depth[p] < c.maxDepth && next <= n;
        uint256 e = _e();
        uint256[] memory a = _use(e);
        // add it to the model and look what it does to the nodes above
        uint256 v = n++;
        (parent[v], depth[v], cap[v], floor[v], expiry[v]) = (p, depth[p] + 1, k, f, x);
        uint256[] memory b = _use(e);
        want = want && _fits(a, b, p, _money(e));
        if (!want) {
            n--;
            (parent[v], depth[v], cap[v], floor[v], expiry[v]) = (0, 0, 0, 0, 0);
        }
        _same("addNode", done, want, why);
    }

    function _doLimits() internal {
        uint256 v = _oneIn(12) || !_alive(0) ? 0 : _someNode();
        uint256 by = _entitled(v);
        uint256 e = _e();
        uint256[] memory a = _use(e);
        uint256 p = parent[v];
        uint256 f;
        {
            uint256 k = _upTo(5);
            if (v == 0 && !_oneIn(4)) f = _min(MAX80, _childFloors(0) + _upTo(c.unit));
            else if (k == 0) f = _around(_childFloors(v), MAX80);
            else if (k == 1 && v != 0) f = _around(_sat(floor[p], _sat(_childFloors(p), stopAt[v] == 0 ? floor[v] : 0)), MAX80);
            else if (k == 2) f = _around(a[v], MAX80);
            else if (k == 3) f = _upTo(_min(MAX80, c.unit));
            else if (k == 4) f = 0;
            else f = _around(floor[v], MAX80);
        }
        uint256 m = v == 0 && !_oneIn(6)
            ? f
            : _oneIn(3) ? _around(f, MAX80) : _oneIn(3) ? _around(a[v], MAX80) : _min(MAX80, f + _upTo(c.unit));
        uint256 x = v == 0 && !_oneIn(6) ? MAX32 : _someExpiry();
        bool want = _above(by, v) && (by != v || v == 0) && (by == 0 || _alive(by)) && _notStopped(v);
        want = want && f <= m && f >= _childFloors(v) && (v != 0 || f == m);
        if (v != 0 && want) want = _childFloors(p) - floor[v] + f <= floor[p];
        (bool done, bytes memory why) =
            _act(_auth(by), abi.encodeCall(Leash.setLimits, (uint32(by), uint32(v), uint80(m), uint80(f), uint32(x))));
        if (want) {
            (uint256 m0, uint256 f0, uint256 x0) = (cap[v], floor[v], expiry[v]);
            (cap[v], floor[v], expiry[v]) = (m, f, x);
            if (v != 0) want = _fits(a, _use(e), p, _money(e));
            if (!want) (cap[v], floor[v], expiry[v]) = (m0, f0, x0);
        }
        _same("setLimits", done, want, why);
    }

    function _doStop(bool bySecret) internal {
        uint256 v = _oneIn(2) ? n - 1 : _upTo(n - 1); // rather the newest, so that the tree lives longer
        if (v == 0 && !_oneIn(80)) return;
        uint256[] memory was = new uint256[](n);
        for (uint256 u; u < n; ++u) {
            was[u] = vault.available(u);
        }
        bool done;
        bytes memory why;
        bool want = true; // also if it is stopped already
        if (bySecret) {
            (done, why) = _act(address(0xABCD), abi.encodeCall(Leash.stopWithSecret, (v, v == 0 ? ROOT_STOP_SECRET : bytes32(v))));
        } else {
            uint256 by = _oneIn(4) ? v : _entitled(v);
            want = _above(by, v) && (by == 0 || _alive(by));
            (done, why) = _act(_auth(by), abi.encodeCall(Leash.stopNode, (uint32(by), uint32(v))));
        }
        _same(bySecret ? "stopWithSecret" : "stopNode", done, want, why);
        if (!done) return;
        if (stopAt[v] == 0) stopAt[v] = _e() + 1;
        for (uint256 u; u < n; ++u) {
            assertEq(vault.available(u), _above(v, u) ? 0 : was[u], "stopping changes nothing for the others"); // property 5
        }
    }

    function _spender() internal returns (uint256 v) {
        if (_oneIn(12)) return _upTo(n - 1);
        for (uint256 i; i < 10; ++i) {
            v = _upTo(n - 1);
            if (vault.available(v) != 0) return v;
        }
    }

    function _somePayee(uint256 v) internal returns (address payee) {
        for (uint256 i; i < 6; ++i) {
            payee = _payee(_rnd());
            if (_payeeOk(v, payee)) return payee;
        }
    }

    function _someAmount(uint256 v) internal returns (uint256) {
        uint256 e = _e();
        uint256 k = _upTo(11);
        if (k == 0) return _around(_sat(floor[v], _use(e)[v]), MAX80);
        if (k == 1) return _around(_sat(cap[v], _use(e)[v]), MAX80);
        if (k == 2) return _around(free, MAX80);
        if (k < 7) return 1 + _upTo(_modelAvailable(v) / 4);
        if (k < 9) return _upTo(_modelAvailable(v));
        return _around(_modelAvailable(v), MAX80);
    }

    function _spendFits(uint256 v, uint256 a, address payee) internal returns (bool want) {
        want = a != 0 && a <= free && _alive(v) && _payeeOk(v, payee);
        // the two ways to say it have to agree: "not more than available" and "every cap on the way up holds"
        uint256 e = _e();
        uint256[] memory x = _use(e);
        uint256 money = _money(e);
        own[v][e] += a;
        bool fits = _fits(x, _use(e), v, money);
        own[v][e] -= a;
        if (a != 0 && a <= free && _alive(v)) assertEq(fits, a <= _modelAvailable(v), "the model disagrees with itself");
        want = want && fits;
    }

    function _doPay() internal {
        uint256 v = _spender();
        uint256 a = _someAmount(v);
        address payee = _somePayee(v);
        bool want = _spendFits(v, a, payee);
        (bool done, bytes memory why) = _act(_auth(v), abi.encodeCall(Leash.pay, (uint32(v), payee, uint80(a))));
        _same("pay", done, want, why);
        if (!done) return;
        own[v][_e()] += a;
        free -= a;
    }

    function _doReserve(bool oneTime) internal {
        uint256 v = _spender();
        uint256 a = _someAmount(v);
        address payee = _somePayee(v);
        uint256 x = block.timestamp + _upTo(_oneIn(3) ? c.period : term);
        // the shortest and the longest time, and one second too little or too much
        if (_oneIn(8)) x = _oneIn(3) ? _someExpiry() : block.timestamp + (_oneIn(2) ? 0 : term) + _upTo(1);
        if (x > MAX32) x = MAX32;
        bytes32 s = bytes32(++salt);
        bytes32 id = vault.reservationId(v, s);
        Res memory r = Res(id, v, _e(), x, a, payee, oneTime, false, 0, 0, 0);
        bytes memory data;
        if (oneTime) {
            data = abi.encodeCall(Leash.reserveOneTimePayment, (uint32(v), s, payee, uint80(a), uint40(x), _paymentHash(id)));
        } else {
            r.chainLength = 1 + _upTo(3);
            r.price = a / r.chainLength;
            r.left = a = r.price * r.chainLength;
            bytes32 root = _leaf(id, 0, r.chainLength, _last(id, 0));
            data = abi.encodeCall(
                Leash.reserveStream, (uint32(v), s, payee, uint80(r.price), uint40(x), uint16(r.chainLength), 0, root)
            );
        }
        bool want = _spendFits(v, a, payee) && x > block.timestamp && x <= block.timestamp + term;
        (bool done, bytes memory why) = _act(_auth(v), data);
        _same(oneTime ? "reserveOneTime" : "reserveStream", done, want, why);
        if (!done) return;
        own[v][_e()] += a;
        free -= a;
        res.push(r);
    }

    function _someRes() internal returns (bool found, uint256 i) {
        for (uint256 k; k < 8 && res.length != 0; ++k) {
            i = _oneIn(2) && res.length > 3 ? res.length - 1 - _upTo(2) : _upTo(res.length - 1); // rather the newest
            if (res[i].left != 0) return (true, i);
        }
        return (res.length != 0, i);
    }

    function _doClaim() internal {
        (bool found, uint256 i) = _someRes();
        if (!found) return;
        Res storage r = res[i];
        if (r.oneTime) {
            bool want = !r.collected && r.left != 0 && block.timestamp < r.expiry;
            uint256 before = usd.balanceOf(r.payee);
            vm.prank(address(0xABCD));
            (bool done,) = address(usd)
                .call(
                    abi.encodeCall(
                        usd.transferWithAuthorization,
                        (
                            address(vault),
                            r.payee,
                            r.left,
                            0,
                            r.expiry,
                            r.id,
                            _oneTimeSignature(r.id, _oneIn(9) ? bytes32(0) : r.id)
                        )
                    )
                );
            if (!done && want) return; // the wrong secret
            assertEq(done, want, "collect");
            assertEq(usd.balanceOf(r.payee) - before, done ? r.left : 0, "collect");
            if (done) r.collected = true;
            ++tally["collect"][done ? 0 : 1];
        } else {
            uint256 k = 1 + _upTo(r.chainLength - 1);
            (bool done, bytes memory why) = _act(
                address(0xABCD),
                abi.encodeCall(Leash.claim, (r.id, 0, k, _link(r.id, 0, r.chainLength, _last(r.id, 0), k), new bytes32[](0)))
            );
            _same("claim", done, k > r.claimed && r.left != 0, why);
            if (!done) return;
            r.left -= (k - r.claimed) * r.price;
            r.claimed = k;
        }
    }

    function _doRelease() internal {
        (bool found, uint256 i) = _someRes();
        if (!found) return;
        Res storage r = res[i];
        address who = _oneIn(2) ? r.payee : _oneIn(2) ? _auth(0) : _auth(r.node);
        bool want = r.left != 0 && (r.collected || who == r.payee || block.timestamp >= r.expiry); // property 7
        (bool done, bytes memory why) = _act(who, abi.encodeCall(Leash.release, (r.id)));
        _same(r.epoch == _e() ? "release (same epoch)" : "release (later epoch)", done, want, why);
        if (!done) return;
        if (!r.collected) {
            own[r.node][r.epoch] -= r.left;
            free += r.left;
        }
        r.left = 0;
    }

    function _doPayees() internal {
        uint256 v = _someNode();
        uint256 by = _entitled(v);
        bool may = _above(by, v) && (by != v || v == 0) && (by == 0 || _alive(by));
        bool on = _oneIn(5);
        if (_oneIn(2)) {
            (bool done, bytes memory why) = _act(_auth(by), abi.encodeCall(Leash.restrictPayees, (uint32(by), uint32(v), on)));
            _same("restrictPayees", done, may, why);
            if (done) restricted[v] = on;
        } else {
            address payee = _payee(_rnd());
            (bool done, bytes memory why) = _act(_auth(by), abi.encodeCall(Leash.allowPayee, (uint32(by), uint32(v), payee, !on)));
            _same("allowPayee", done, may, why);
            if (done) ok[v][payee] = !on;
        }
    }

    function _doTime() internal {
        uint256 k = _upTo(9);
        uint256 t = block.timestamp;
        uint256 next = (_e() + 1) * c.period;
        if (k == 0) t = next;
        else if (k == 1) t = next - 1;
        else if (k == 2) t = next + _upTo(2 * c.period);
        else if (k == 3 && res.length != 0) t = _max(t, _min(res[_upTo(res.length - 1)].expiry, t + 3 * c.period));
        else if (k == 4) t = _max(t, _min(expiry[_upTo(n - 1)], t + 3 * c.period));
        else if (k == 5 && c.far) t += _upTo(5) * 365 days;
        else t += _upTo(c.period / 6);
        if (t < MAX32 - 1) vm.warp(t);
    }

    function _step() internal {
        if (_oneIn(3)) _doTime();
        _peaks();
        uint256 k = _upTo(99);
        bool few = n < c.maxNodes;
        if (k < 6) _doDeposit();
        else if (k < 8) _doRecord();
        else if (k < 11) _doWithdraw();
        else if (k < (few && c.chain ? 50 : few ? 28 : 13)) _doAdd();
        else if (k < 42) _doLimits();
        else if (k < 44) _doStop(true);
        else if (k < 46) _doStop(false);
        else if (k < 64) _doPay();
        else if (k < 71) _doReserve(true);
        else if (k < 79) _doReserve(false);
        else if (k < 86) _doClaim();
        else if (k < 95) _doRelease();
        else if (k < 99) _doPayees();
        else if (_oneIn(3)) _doEmergency();
        _peaks();
        _check("after the step");
    }

    /// @dev Whatever happened before, the owner can bring it to an end: all reservations come back, every node can be stopped, and all
    /// the money can be withdrawn.
    function _end() internal {
        vm.warp(block.timestamp + term + 1);
        for (uint256 i; i < res.length; ++i) {
            if (vault.reservation(res[i].id).left != 0) vault.release(res[i].id);
        }
        assertEq(vault.reserved(), 0);
        for (uint256 v = 1; v < n; ++v) {
            vm.prank(_auth(0));
            vault.stopNode(0, uint32(v));
            assertEq(vault.available(v), 0);
        }
        for (uint256 v; v < n; ++v) {
            assertEq(vault.node(v).limits.childFloors, 0);
        }
        vault.recordDeposit();
        vm.prank(_auth(0));
        vault.withdraw(address(0xCAFE), type(uint112).max);
        assertEq(usd.balanceOf(address(vault)), 0);
    }
}
