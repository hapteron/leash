// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {IERC3009} from "../src/IERC3009.sol";
import {Leash} from "../src/Leash.sol";
import {IActions} from "./support/IActions.sol";
import {LeashTest} from "./support/LeashTest.sol";
import {TestDollar} from "./support/TestDollar.sol";

/// @dev Like wrapped ether and the wrapped coins of other chains: a call that it does not know is a deposit. In a static call, a
/// deposit uses up all the gas.
contract WrappedCoin {
    mapping(address account => uint256) public balanceOf;

    receive() external payable {
        _deposit();
    }

    fallback() external payable {
        _deposit();
    }

    function _deposit() private {
        balanceOf[msg.sender] += msg.value;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

/// @dev Like the first dollar tokens: `transfer` answers nothing.
contract SilentDollar {
    mapping(address account => uint256) public balanceOf;

    constructor(address first) {
        balanceOf[first] = 1000e6;
    }

    function transfer(address to, uint256 amount) external {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
    }
}

/// @dev Answers the two questions about EIP-3009 with whatever it was given. At the question `failing`, it fails with this answer.
contract Answers {
    bytes private _state;
    bytes private _domain;
    bytes4 private immutable _failing;

    constructor(bytes memory state, bytes memory domain, bytes4 failing) {
        (_state, _domain, _failing) = (state, domain, failing);
    }

    fallback(bytes calldata question) external returns (bytes memory answer) {
        answer = bytes4(question) == IERC3009.DOMAIN_SEPARATOR.selector ? _domain : _state;
        if (bytes4(question) != _failing) return answer;
        assembly ("memory-safe") {
            revert(add(answer, 32), mload(answer))
        }
    }
}

/// @dev Knows which authorizations were used, but does not tell its domain.
contract NoDomain {
    function authorizationState(address, bytes32) external pure returns (bool) {
        return false;
    }
}

/// @dev Its issuer can destroy money.
contract IssuedDollar is TestDollar {
    function destroy(address account, uint256 amount) external {
        _burn(account, amount);
    }
}

/// @dev Makes a call in the middle of every transfer.
contract CallingDollar is TestDollar {
    address private _callee;
    bytes private _data;
    bool public worked;
    bytes public answer;

    function callDuringTransfers(address callee, bytes calldata data) external {
        (_callee, _data) = (callee, data);
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (_data.length != 0) (worked, answer) = _callee.call(_data);
    }
}

/// @notice Tokens as they are: what the vault can use, what it finds out about them, and what a token cannot do to it.
contract TokensTest is LeashTest {
    address private constant SHOP = address(0x5E11);

    function setUp() public {
        vm.warp(1_800_000_000);
        _base();
    }

    function _createWith(address token) private {
        Leash.Settings memory s = _settings();
        s.token = IERC20(token);
        vault = _create(s);
    }

    function _reserveStream(uint256 units, uint256 price) private returns (bytes32 id) {
        id = vault.reservationId(0, bytes32(nextNonce));
        bytes32 root = _leaf(id, 0, units, _last(id, 0));
        uint40 expiry = uint40(block.timestamp + 1 hours);
        _do(0, abi.encodeCall(IActions.reserveStream, (SHOP, uint80(price), expiry, uint16(units), 0, root)));
    }

    function _claim(bytes32 id, uint256 units, uint256 k) private {
        vault.claim(id, 0, k, _link(id, 0, units, _last(id, 0), k), new bytes32[](0));
    }

    /// @dev Everything that a vault does with a token that has no EIP-3009. It holds 100e6.
    function _useAll(IERC20 token) private {
        assertFalse(vault.oneTimePayments());
        assertEq(vault.recordDeposit(), 100e6);
        _do(0, _pay(SHOP, 10e6));
        bytes32 id = _reserveStream(10, 1e6);
        _claim(id, 10, 4);
        assertEq(token.balanceOf(SHOP), 14e6);
        vm.warp(block.timestamp + 1 hours);
        vault.release(id);
        assertEq(vault.funds().free, 86e6);
        _do(0, abi.encodeCall(IActions.withdraw, (SHOP, 6e6)));
        vault.emergencyWithdraw(EMERGENCY_SECRET);
        assertEq(token.balanceOf(EMERGENCY_ADDRESS), 80e6);
        assertEq(token.balanceOf(address(vault)), 0);
    }

    function test_wrapped_coins() public {
        WrappedCoin coin = new WrappedCoin();
        Leash.Settings memory s = _settings();
        s.token = IERC20(address(coin));
        address root = _authority(Key(false, ROOT));
        // With all gas for the question whether it has EIP-3009, this would need more than 200 million.
        vault = Leash(factory.create{gas: 5_000_000}(s, root, bytes32(0)));
        keys[address(vault)][0] = Key(false, ROOT);
        (bool paid,) = address(coin).call{value: 100e6}("");
        assertTrue(paid);
        coin.transfer(address(vault), 100e6);
        _useAll(IERC20(address(coin)));
    }

    function test_a_token_that_answers_nothing_to_a_transfer() public {
        SilentDollar token = new SilentDollar(address(this));
        _createWith(address(token));
        token.transfer(address(vault), 100e6);
        _useAll(IERC20(address(token)));
    }

    function _hasOneTimePayments(address token) private returns (bool) {
        _createWith(token);
        return vault.oneTimePayments();
    }

    function test_one_time_payments_need_the_views_of_eip3009() public {
        (bytes memory unused, bytes memory domain) = (abi.encode(false), abi.encode(keccak256("domain")));
        assertTrue(_hasOneTimePayments(address(new Answers(unused, domain, 0))));
        assertTrue(_hasOneTimePayments(address(usd)));
        assertFalse(_hasOneTimePayments(address(new NoDomain())));
        // some tokens give the same answer to everything that they do not know
        bytes[5] memory same = [bytes(""), abi.encode(0), abi.encode(1), abi.encode(18), abi.encode(0, 0)];
        for (uint256 i; i < same.length; ++i) {
            assertFalse(_hasOneTimePayments(address(new Answers(same[i], same[i], 0))));
        }
        // or know only one of the two
        bytes[4] memory wrong = [bytes(""), abi.encode(1), abi.encode(18), abi.encodePacked(uint128(0))];
        for (uint256 i; i < wrong.length; ++i) {
            assertFalse(_hasOneTimePayments(address(new Answers(wrong[i], domain, 0))));
        }
        wrong = [bytes(""), abi.encode(0), abi.encodePacked(address(1)), abi.encode(1, 1)];
        for (uint256 i; i < wrong.length; ++i) {
            assertFalse(_hasOneTimePayments(address(new Answers(unused, wrong[i], 0))));
        }
        // or fail with what would be a good answer
        assertFalse(_hasOneTimePayments(address(new Answers(unused, domain, IERC3009.authorizationState.selector))));
        assertFalse(_hasOneTimePayments(address(new Answers(unused, domain, IERC3009.DOMAIN_SEPARATOR.selector))));
    }

    /// @dev Then less is there than the vault has counted, also after somebody has paid in again.
    function test_what_is_left_can_be_withdrawn_after_the_issuer_destroyed_money() public {
        IssuedDollar token = new IssuedDollar();
        _createWith(address(token));
        token.mint(address(vault), 100e6);
        vault.recordDeposit();
        token.destroy(address(vault), 100e6);
        token.mint(address(vault), 70e6);
        assertEq(vault.recordDeposit(), 0);
        uint256 snapshot = vm.snapshotState();
        vm.expectEmit();
        emit Leash.EmergencyWithdrawal(70e6);
        vault.emergencyWithdraw(EMERGENCY_SECRET);
        assertEq(token.balanceOf(EMERGENCY_ADDRESS), 70e6);
        assertEq(vault.funds().free, 30e6);
        vm.revertToState(snapshot);
        _do(0, abi.encodeCall(IActions.withdraw, (SHOP, type(uint112).max)));
        assertEq(token.balanceOf(SHOP), 70e6);
    }

    /// @dev While the vault makes a transfer, neither the token nor anybody whom it tells about it can do anything in the vault.
    function test_nothing_can_be_done_while_the_vault_makes_a_transfer() public {
        CallingDollar token = new CallingDollar();
        _createWith(address(token));
        token.mint(address(vault), 100e6);
        vault.recordDeposit();
        bytes32 id = _reserveStream(10, 1e6);
        CallingDollar other = new CallingDollar();
        other.mint(address(vault), 5);
        bytes[] memory inner = _everything(id);
        for (uint256 i; i < inner.length; ++i) {
            for (uint256 outer; outer < 5; ++outer) {
                uint256 snapshot = vm.snapshotState();
                CallingDollar moving = outer == 3 ? other : token;
                moving.callDuringTransfers(address(vault), inner[i]);
                if (outer == 0) _do(0, _pay(SHOP, 1e6));
                if (outer == 1) _claim(id, 10, 2);
                if (outer == 2) _do(0, abi.encodeCall(IActions.withdraw, (SHOP, 1e6)));
                if (outer == 3) _do(0, abi.encodeCall(IActions.withdrawOtherToken, (address(other), SHOP, 5)));
                if (outer == 4) vault.emergencyWithdraw(EMERGENCY_SECRET);
                assertFalse(moving.worked());
                assertEq(moving.answer(), abi.encodeWithSelector(ReentrancyGuardTransient.ReentrancyGuardReentrantCall.selector));
                vm.revertToState(snapshot);
            }
        }
    }

    /// @dev Every function that changes something. The lock is looked at first, so it does not matter who calls.
    function _everything(bytes32 id) private view returns (bytes[] memory f) {
        f = new bytes[](19);
        uint32 later = uint32(block.timestamp + 1 days);
        f[0] = abi.encodeCall(vault.pay, (0, SHOP, 1));
        f[1] = abi.encodeCall(vault.reserveOneTimePayment, (0, 0, SHOP, 1, later, 0));
        f[2] = abi.encodeCall(vault.reserveStream, (0, 0, SHOP, 1, later, 1, 0, 0));
        f[3] = abi.encodeCall(vault.addNode, (0, 0, 0, 1, 0, later, SHOP, 0));
        f[4] = abi.encodeCall(vault.setLimits, (0, 0, 1, 1, later));
        f[5] = abi.encodeCall(vault.setAuthority, (0, 0, SHOP));
        f[6] = abi.encodeCall(vault.setStopHash, (0, 0, 0));
        f[7] = abi.encodeCall(vault.restrictPayees, (0, 0, true));
        f[8] = abi.encodeCall(vault.allowPayee, (0, 0, SHOP, true));
        f[9] = abi.encodeCall(vault.stopNode, (0, 0));
        f[10] = abi.encodeCall(vault.withdraw, (SHOP, 1));
        f[11] = abi.encodeCall(vault.withdrawOtherToken, (IERC20(address(usd)), SHOP, 1));
        f[12] = abi.encodeCall(vault.recordDeposit, ());
        f[13] = abi.encodeCall(vault.stopWithSecret, (0, ROOT_STOP_SECRET));
        f[14] = abi.encodeCall(vault.emergencyWithdraw, (EMERGENCY_SECRET));
        f[15] = abi.encodeCall(vault.claim, (id, 0, 1, _link(id, 0, 10, _last(id, 0), 1), new bytes32[](0)));
        f[16] = abi.encodeCall(vault.release, (id));
        f[17] = abi.encodeCall(vault.tryMulticall, (1000, _one(abi.encodeCall(vault.recordDeposit, ()))));
        f[18] = abi.encodeCall(vault.multicall, (_one(abi.encodeCall(vault.recordDeposit, ()))));
    }
}
