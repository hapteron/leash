// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {Leash} from "../src/Leash.sol";
import {IActions} from "./support/IActions.sol";
import {LeashTest} from "./support/LeashTest.sol";

contract PlainToken is ERC20("Plain", "PLN") {
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @notice x402 payments: a one-time payment is an EIP-3009 transfer that the vault confirms through ERC-1271.
contract OneTimePaymentsTest is LeashTest {
    address private constant SHOP = address(0x5409);
    bytes32 private constant SECRET = "only the agent knows";
    uint256 private agent;
    uint40 private expiry;

    function setUp() public {
        vm.warp(1_800_000_000);
        _base();
        vault = _create(_settings());
        _fund(1000e6);
        agent = _addNode(0, 0, 50e6, 0);
        expiry = uint40(block.timestamp + 5 minutes);
    }

    function _reserve(uint256 amount) private returns (bytes32 id) {
        return _do(agent, abi.encodeCall(IActions.reserveOneTimePayment, (SHOP, uint80(amount), expiry, _paymentHash(SECRET))));
    }

    /// @dev What an x402 facilitator does with the shop's payment payload.
    function _collect(bytes32 id, address to, uint256 amount, bytes32 secret) private {
        usd.transferWithAuthorization(address(vault), to, amount, 0, expiry, id, _oneTimeSignature(id, secret));
    }

    function test_a_shop_is_paid_as_from_any_other_account() public {
        bytes32 id = _reserve(3e6);
        assertEq(vault.reserved(), 3e6);
        assertEq(vault.available(agent), 47e6);
        _collect(id, SHOP, 3e6, SECRET);
        assertEq(usd.balanceOf(SHOP), 3e6);

        // until it is released, the collected payment still counts as reserved; so a new deposit is counted too low, never too high
        usd.mint(address(vault), 5e6);
        assertEq(vault.recordDeposit(), 2e6);
        vault.release(id);
        assertEq(vault.reserved(), 0);
        assertEq(vault.recordDeposit(), 3e6);
        assertEq(vault.available(agent), 47e6, "a collected payment stays spent");
        assertEq(usd.balanceOf(address(vault)), vault.funds().free);
    }

    function test_a_payment_is_collected_once() public {
        bytes32 id = _reserve(3e6);
        _collect(id, SHOP, 3e6, SECRET);
        vm.expectRevert("authorization is used");
        _collect(id, SHOP, 3e6, SECRET);
        vault.release(id);
        vm.expectRevert("authorization is used");
        _collect(id, SHOP, 3e6, SECRET);
        vm.expectRevert(Leash.NothingToDo.selector);
        vault.release(id);
    }

    function test_only_the_reserved_payment_is_confirmed() public {
        bytes32 id = _reserve(3e6);
        bytes memory no = "invalid signature";
        vm.expectRevert(no); // not without the secret
        _collect(id, SHOP, 3e6, "wrong secret");
        vm.expectRevert(no); // not to anyone else
        _collect(id, address(0xBAD), 3e6, SECRET);
        vm.expectRevert(no); // not more, not less
        _collect(id, SHOP, 3e6 + 1, SECRET);
        vm.expectRevert(no);
        _collect(id, SHOP, 3e6 - 1, SECRET);
        vm.expectRevert(no); // not under another nonce
        usd.transferWithAuthorization(address(vault), SHOP, 3e6, 0, expiry, "other", _oneTimeSignature(id, SECRET));
        vm.expectRevert(no); // not with a later expiry
        usd.transferWithAuthorization(address(vault), SHOP, 3e6, 0, expiry + 1, id, _oneTimeSignature(id, SECRET));

        bytes32 good = vault.oneTimePaymentDigest(id);
        assertEq(vault.isValidSignature(good, _oneTimeSignature(id, SECRET)), IERC1271.isValidSignature.selector);
        bytes4 bad = 0xffffffff;
        assertEq(vault.isValidSignature(~good, _oneTimeSignature(id, SECRET)), bad);
        assertEq(vault.isValidSignature(good, abi.encode(bytes32("LEASH"), id, SECRET, 0)), bad);
        assertEq(vault.isValidSignature(good, abi.encode(bytes32("HSAEL"), id, SECRET)), bad);
        assertEq(vault.isValidSignature(good, ""), bad);
        assertEq(vault.isValidSignature(vault.oneTimePaymentDigest(0), _oneTimeSignature(0, 0)), bad);
    }

    /// @dev A stream has its root in the field that holds the hash of the secret of a one-time payment. ERC-1271 must not accept
    /// it.
    function test_a_stream_is_not_a_one_time_payment() public {
        bytes32 id = _do(agent, abi.encodeCall(IActions.reserveStream, (SHOP, 1e6, expiry, 3, 0, _paymentHash(SECRET))));
        bytes32 hash = vault.oneTimePaymentDigest(id);
        assertEq(vault.isValidSignature(hash, _oneTimeSignature(id, SECRET)), bytes4(0xffffffff));
        bytes32 payment = _reserve(1e6);
        vm.expectRevert(abi.encodeWithSelector(Leash.NoSuchReservation.selector, payment));
        vault.claim(payment, 0, 1, SECRET, new bytes32[](0));
    }

    /// @dev Before the payment expires, the agent cannot take the money back. From then on, the token refuses the transfer. There
    /// is no moment at which both are possible.
    function test_an_unused_payment_can_be_released_when_it_expires() public {
        bytes32 id = _reserve(3e6);
        vm.warp(expiry - 1);
        vm.expectRevert(abi.encodeWithSelector(Leash.TooEarly.selector, expiry));
        vault.release(id);
        uint256 snapshot = vm.snapshotState();
        _collect(id, SHOP, 3e6, SECRET);
        vm.revertToState(snapshot);
        vm.warp(expiry);
        vm.expectRevert("authorization is expired");
        _collect(id, SHOP, 3e6, SECRET);
        vault.release(id);
        assertEq(vault.available(agent), 50e6);
        assertEq(vault.reserved(), 0);
    }

    /// @dev The shortest payment that the vault accepts can be collected in the second in which it is made.
    function test_the_shortest_payment_can_be_collected() public {
        expiry = uint40(block.timestamp + 1);
        _collect(_reserve(3e6), SHOP, 3e6, SECRET);
        assertEq(usd.balanceOf(SHOP), 3e6);
    }

    function test_the_shop_can_give_a_payment_back() public {
        bytes32 id = _reserve(3e6);
        vm.prank(SHOP);
        vault.release(id);
        assertEq(vault.available(agent), 50e6);
        vm.expectRevert("invalid signature");
        _collect(id, SHOP, 3e6, SECRET);
        vm.expectRevert("invalid signature"); // not even a transfer of nothing, which is what is left
        _collect(id, SHOP, 0, SECRET);
    }

    /// @dev A shop whose account is a post-quantum key cannot call the vault. It signs, and somebody else sends it.
    function test_a_shop_can_give_a_payment_back_with_a_signature() public {
        Key memory shop = Key(false, 99);
        bytes32 id =
            _do(agent, abi.encodeCall(IActions.reserveOneTimePayment, (_authority(shop), 3e6, expiry, _paymentHash(SECRET))));
        forwarder.execute(_signed(shop, abi.encodeCall(Leash.release, (id))));
        assertEq(vault.available(agent), 50e6);
    }

    /// @dev If a shop collects a payment and then "gives it back", nothing is returned to the budget of the agent.
    function test_a_collected_payment_cannot_be_given_back() public {
        bytes32 id = _reserve(3e6);
        _collect(id, SHOP, 3e6, SECRET);
        vm.prank(SHOP);
        vault.release(id);
        assertEq(vault.available(agent), 47e6);
        assertEq(usd.balanceOf(address(vault)), vault.funds().free);
    }

    function test_stopping_the_agent_does_not_change_a_payment() public {
        bytes32 id = _reserve(3e6);
        vault.stopWithSecret(agent, bytes32(agent));
        _collect(id, SHOP, 3e6, SECRET);
        assertEq(usd.balanceOf(SHOP), 3e6);
    }

    /// @dev Money that was reserved in one epoch and released in a later one is free again. The budget of the first epoch stays used.
    function test_money_returned_in_a_later_epoch() public {
        expiry = uint40(block.timestamp + 2 days);
        bytes32 id = _reserve(50e6);
        vm.warp(expiry);
        assertEq(vault.available(agent), 50e6);
        vault.release(id);
        assertEq(vault.available(agent), 50e6);
        assertEq(vault.funds().free, 1000e6);
        _do(agent, _pay(SHOP, 50e6));
    }

    function test_payee_restrictions_apply_to_reservations() public {
        _do(0, abi.encodeCall(IActions.restrictPayees, (uint32(agent), true)));
        bytes memory no = abi.encodeWithSelector(Leash.PayeeNotAllowed.selector, agent, SHOP);
        _fails(agent, abi.encodeCall(IActions.reserveOneTimePayment, (SHOP, 1e6, expiry, _paymentHash(SECRET))), no);
        _fails(agent, abi.encodeCall(IActions.reserveStream, (SHOP, 1, expiry, 3, 0, 0)), no);
        _fails(agent, _pay(SHOP, 1e6), no);
        _do(0, abi.encodeCall(IActions.allowPayee, (uint32(agent), SHOP, true)));
        _collect(_reserve(3e6), SHOP, 3e6, SECRET);
    }

    /// @dev With a token without EIP-3009, a one-time payment could never be released, so it cannot be reserved either.
    function test_tokens_without_eip3009_have_no_one_time_payments() public {
        PlainToken plain = new PlainToken();
        Leash.Settings memory s = _settings();
        s.token = IERC20(address(plain));
        vault = _create(s);
        plain.mint(address(vault), 100e6);
        vault.recordDeposit();
        assertFalse(vault.oneTimePayments());
        bytes memory no = abi.encodeWithSelector(Leash.NoOneTimePayments.selector);
        _fails(0, abi.encodeCall(IActions.reserveOneTimePayment, (SHOP, 1e6, expiry, 0)), no);
        _do(0, _pay(SHOP, 1e6));
        assertEq(plain.balanceOf(SHOP), 1e6);
    }
}
