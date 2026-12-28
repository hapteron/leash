// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Leash} from "../src/Leash.sol";
import {IActions} from "./support/IActions.sol";
import {LeashTest} from "./support/LeashTest.sol";

/// @dev Makes random requests in the name of an owner, several agents and their payees, and keeps its own record of the
/// money next to the vault's.
contract Handler is LeashTest {
    struct Entry {
        bytes32 id;
        uint256 node;
        uint256 epoch;
        uint256 chainLength;
        uint256 price;
        bool oneTime;
        bool collected;
        uint40 expiry;
        uint80 amount;
    }

    address internal constant PAYEE = address(0xBEEF);
    uint256 internal constant MAX_NODES = 9;

    Entry[] public entries;
    uint256 public minted;
    uint256 public unrecorded;
    mapping(uint256 node => mapping(uint256 epoch => uint256)) public own; // signed by this node itself
    mapping(uint256 node => mapping(uint256 epoch => uint256)) public peak; // highest cap in force
    mapping(string => uint256) public calls;

    constructor() {
        vm.warp(1_800_000_000);
        _base();
        Leash.Settings memory s = _settings();
        s.maxDepth = 4;
        vault = _create(s);
        _fund(400e6);
        minted = 400e6;
        for (uint256 i; i < 3; ++i) {
            _addNode(0, i, 60e6 - i * 10e6, 20e6 - i * 5e6);
        }
        _recordCaps();
    }

    function leash() external view returns (Leash) {
        return vault;
    }

    function token() external view returns (address) {
        return address(usd);
    }

    function count() external view returns (uint256) {
        return entries.length;
    }

    function under(uint256 u, uint256 v) public view returns (bool) {
        while (v != u && v != 0) {
            v = vault.node(v).status.parent;
        }
        return v == u;
    }

    function _recordCaps() private {
        uint256 e = vault.epoch();
        for (uint256 v; v < vault.size(); ++v) {
            uint256 cap = vault.node(v).limits.cap;
            if (cap > peak[v][e]) peak[v][e] = cap;
        }
    }

    modifier counted(string memory name) {
        _recordCaps();
        _;
        _recordCaps();
        ++calls[name];
    }

    function _node(uint256 seed) private view returns (uint256) {
        return seed % vault.size();
    }

    function _spendable(uint256 v, uint256 seed) private view returns (uint256) {
        uint256 most = vault.available(v);
        return seed % 3 == 0 ? most : seed % (most + 1);
    }

    // ---------------------------------------------------------------- what can happen

    function pay(uint256 v, uint256 amount) external counted("pay") {
        v = _node(v);
        amount = _spendable(v, amount);
        if (amount == 0) return;
        _do(v, _pay(PAYEE, amount));
        own[v][vault.epoch()] += amount;
    }

    function overpay(uint256 v, uint256 extra) external counted("overpay") {
        v = _node(v);
        uint256 amount = vault.available(v) + bound(extra, 1, 1e12);
        require(!_can(v, _pay(PAYEE, amount)), "paid more than available");
    }

    function stream(uint256 v, uint256 chainLength, uint256 price) external counted("stream") {
        v = _node(v);
        chainLength = bound(chainLength, 1, 30);
        price = bound(price, 1, 1e6);
        if (chainLength * price > vault.available(v)) return;
        bytes32 id = vault.reservationId(v, bytes32(nextNonce));
        uint40 expiry = uint40(block.timestamp + 6 hours);
        bytes32 root = _leaf(id, 0, chainLength, _last(id, 0));
        _do(v, abi.encodeCall(IActions.reserveStream, (PAYEE, uint80(price), expiry, uint16(chainLength), 0, root)));
        entries.push(Entry(id, v, vault.epoch(), chainLength, price, false, false, expiry, uint80(chainLength * price)));
        own[v][vault.epoch()] += chainLength * price;
    }

    function claim(uint256 i, uint256 k) external counted("claim") {
        if (entries.length == 0) return;
        Entry memory b = entries[i % entries.length];
        if (b.oneTime || vault.reservation(b.id).left == 0) return;
        uint256 claimed = vault.reservation(b.id).claimed;
        if (claimed == b.chainLength) return;
        k = bound(k, claimed + 1, b.chainLength);
        vault.claim(b.id, 0, k, _link(b.id, 0, b.chainLength, _last(b.id, 0), k), new bytes32[](0));
    }

    function oneTimePayment(uint256 v, uint256 amount) external counted("oneTimePayment") {
        v = _node(v);
        amount = _spendable(v, amount);
        if (amount == 0) return;
        bytes32 id = vault.reservationId(v, bytes32(nextNonce));
        uint40 expiry = uint40(block.timestamp + 6 hours);
        _do(v, abi.encodeCall(IActions.reserveOneTimePayment, (PAYEE, uint80(amount), expiry, _paymentHash(id))));
        entries.push(Entry(id, v, vault.epoch(), 0, 0, true, false, expiry, uint80(amount)));
        own[v][vault.epoch()] += amount;
    }

    function collect(uint256 i) external counted("collect") {
        if (entries.length == 0) return;
        Entry storage b = entries[i % entries.length];
        if (!b.oneTime || b.collected || vault.reservation(b.id).left == 0 || block.timestamp >= b.expiry) return;
        usd.transferWithAuthorization(address(vault), PAYEE, b.amount, 0, b.expiry, b.id, _oneTimeSignature(b.id, b.id));
        b.collected = true;
    }

    function release(uint256 i, bool byPayee) external counted("release") {
        if (entries.length == 0) return;
        Entry memory b = entries[i % entries.length];
        uint256 left = vault.reservation(b.id).left;
        if (left == 0 || (!b.collected && !byPayee && block.timestamp < b.expiry)) return;
        if (byPayee) vm.prank(PAYEE);
        vault.release(b.id);
        if (!b.collected) own[b.node][b.epoch] -= left;
    }

    function addNode(uint256 p, uint256 cap, uint256 floor) external counted("addNode") {
        p = _node(p);
        if (vault.size() >= MAX_NODES || vault.node(p).status.depth >= 4) return;
        Leash.Limits memory l = vault.node(p).limits;
        floor = bound(floor, 0, l.floor - l.childFloors);
        cap = bound(cap, floor, 150e6);
        uint256 v = vault.size();
        Key memory k = Key(v % 2 == 0, _secret(v));
        bytes memory action = _addNodeAction(p, cap, floor, block.timestamp + 20 days, k, bytes32(v));
        // a floor cannot be guaranteed in an epoch in which the parent has already spent the money
        if (_can(0, action)) keys[address(vault)][v] = k;
    }

    function setLimits(uint256 v, uint256 cap, uint256 floor) external counted("setLimits") {
        v = _node(v);
        Leash.Limits memory l = vault.node(v).limits;
        floor = bound(floor, l.childFloors, l.childFloors > 60e6 ? l.childFloors : 60e6);
        cap = v == 0 ? floor : bound(cap, floor, 150e6);
        _can(0, abi.encodeCall(IActions.setLimits, (uint32(v), uint80(cap), uint80(floor), uint32(block.timestamp + 20 days))));
    }

    function stopWithSecret(uint256 v, uint256 chance) external counted("stopWithSecret") {
        v = _node(v);
        if (v == 0 || chance % 4 != 0 || vault.node(v).status.stopped) return;
        vault.stopWithSecret(v, bytes32(v));
    }

    function transferIn(uint256 amount) external counted("transferIn") {
        amount = bound(amount, 1, 50e6);
        usd.mint(address(vault), amount);
        minted += amount;
        unrecorded += amount;
    }

    function recordDeposit() external counted("recordDeposit") {
        unrecorded -= vault.recordDeposit();
    }

    function advanceTime(uint256 time) external counted("advanceTime") {
        vm.warp(block.timestamp + bound(time, 1 minutes, 10 hours));
    }
}

/// @notice Long sequences of random requests with real hash chains, one-time payments and jumps in time. Whatever happens,
/// the money adds up and no node and those below it ever exceed its cap.
contract InvariantsTest is LeashTest {
    Handler private handler;
    Leash private leash;

    function setUp() public {
        handler = new Handler();
        leash = handler.leash();
        targetContract(address(handler));
        bytes4[] memory selectors = new bytes4[](13);
        selectors[0] = Handler.pay.selector;
        selectors[1] = Handler.overpay.selector;
        selectors[2] = Handler.stream.selector;
        selectors[3] = Handler.claim.selector;
        selectors[4] = Handler.oneTimePayment.selector;
        selectors[5] = Handler.collect.selector;
        selectors[6] = Handler.release.selector;
        selectors[7] = Handler.addNode.selector;
        selectors[8] = Handler.setLimits.selector;
        selectors[9] = Handler.stopWithSecret.selector;
        selectors[10] = Handler.transferIn.selector;
        selectors[11] = Handler.recordDeposit.selector;
        selectors[12] = Handler.advanceTime.selector;
        targetSelector(FuzzSelector(address(handler), selectors));
    }

    /// forge-config: default.invariant.fail-on-revert = true
    function invariant_money_adds_up() public view {
        uint256 reserved;
        uint256 collected;
        for (uint256 i; i < handler.count(); ++i) {
            (bytes32 id,,,,, bool oneTime, bool used,,) = handler.entries(i);
            uint256 left = leash.reservation(id).left;
            reserved += left;
            if (oneTime && used) collected += left;
        }
        assertEq(leash.reserved(), reserved);
        uint256 held = TestDollarLike(handler.token()).balanceOf(address(leash));
        assertEq(held + collected, uint256(leash.funds().free) + reserved + handler.unrecorded());
        assertEq(held + TestDollarLike(handler.token()).balanceOf(address(0xBEEF)), handler.minted());
    }

    /// forge-config: default.invariant.fail-on-revert = true
    function invariant_no_cap_is_exceeded() public view {
        uint256 e = leash.epoch();
        uint256 n = leash.size();
        for (uint256 u; u < n; ++u) {
            uint256 total;
            for (uint256 v; v < n; ++v) {
                if (handler.under(u, v)) total += handler.own(v, e);
            }
            assertLe(total, handler.peak(u, e));
        }
    }

    function afterInvariant() public {
        string[13] memory names = [
            "pay",
            "overpay",
            "stream",
            "claim",
            "oneTimePayment",
            "collect",
            "release",
            "addNode",
            "setLimits",
            "stopWithSecret",
            "transferIn",
            "recordDeposit",
            "advanceTime"
        ];
        for (uint256 i; i < names.length; ++i) {
            emit log_named_uint(names[i], handler.calls(names[i]));
        }
    }
}

interface TestDollarLike {
    function balanceOf(address) external view returns (uint256);
}
