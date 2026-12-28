// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Leash} from "../src/Leash.sol";
import {IActions} from "./support/IActions.sol";
import {LeashTest} from "./support/LeashTest.sol";

/// @notice Paying by hash: streams with many chains, partial claims, and claims that should fail.
contract StreamsTest is LeashTest {
    address private constant SELLER = address(0x5E11E4);
    uint256 private constant PRICE = 7;
    uint256 private agent;

    struct Chains {
        bytes32 id;
        uint256 chainLength;
        uint256 treeHeight;
        bytes32[][] tree; // tree[0] holds the heads of the chains
    }

    function setUp() public {
        vm.warp(1_800_000_000);
        _base();
        vault = _create(_settings());
        _fund(1000e6);
        agent = _addNode(0, 0, 50e6, 0);
    }

    function _chains(bytes32 id, uint256 chainLength, uint256 treeHeight) private pure returns (Chains memory b) {
        b = Chains(id, chainLength, treeHeight, new bytes32[][](treeHeight + 1));
        b.tree[0] = new bytes32[](1 << treeHeight);
        for (uint256 p; p < b.tree[0].length; ++p) {
            b.tree[0][p] = _leaf(id, p, chainLength, _last(id, p));
        }
        for (uint256 l = 1; l <= treeHeight; ++l) {
            b.tree[l] = new bytes32[](1 << (treeHeight - l));
            for (uint256 i; i < b.tree[l].length; ++i) {
                b.tree[l][i] = _pair(b.tree[l - 1][2 * i], b.tree[l - 1][2 * i + 1]);
            }
        }
    }

    function _path(Chains memory b, uint256 chain) private pure returns (bytes32[] memory path) {
        path = new bytes32[](b.treeHeight);
        for (uint256 l; l < b.treeHeight; ++l) {
            path[l] = b.tree[l][(chain >> l) ^ 1];
        }
    }

    function _reserve(uint256 chainLength, uint256 treeHeight) private returns (Chains memory b) {
        bytes32 id = vault.reservationId(agent, bytes32(nextNonce));
        b = _chains(id, chainLength, treeHeight);
        bytes32 root = b.tree[treeHeight][0];
        _do(
            agent,
            abi.encodeCall(
                IActions.reserveStream,
                (SELLER, uint80(PRICE), uint40(block.timestamp + 1 hours), uint16(chainLength), uint8(treeHeight), root)
            )
        );
    }

    function _claim(Chains memory b, uint256 units) private returns (uint256) {
        (uint256 chain, uint256 k) = _position(b, units);
        bytes32 value = _link(b.id, chain, b.chainLength, _last(b.id, chain), k);
        return vault.claim(b.id, chain, k, value, _path(b, chain));
    }

    /// @dev Where the link worth `units` is: the last link of a chain rather than link 0 of the next.
    function _position(Chains memory b, uint256 units) private pure returns (uint256 chain, uint256 k) {
        chain = (units - 1) / b.chainLength;
        k = units - chain * b.chainLength;
    }

    /// forge-config: default.fuzz.runs = 128
    function testFuzz_every_link_pays_for_its_units(uint256 chainLength, uint256 treeHeight, uint256 a, uint256 b_) public {
        chainLength = bound(chainLength, 1, 40);
        treeHeight = bound(treeHeight, 0, 5);
        Chains memory b = _reserve(chainLength, treeHeight);
        uint256 units = chainLength << treeHeight;
        assertEq(vault.reservation(b.id).left, units * PRICE);
        a = bound(a, 1, units);
        assertEq(_claim(b, a), a * PRICE);
        assertEq(usd.balanceOf(SELLER), a * PRICE);
        b_ = bound(b_, 1, units);
        if (b_ > a) {
            assertEq(_claim(b, b_), (b_ - a) * PRICE);
        } else {
            (uint256 chain, uint256 k) = _position(b, b_);
            bytes32 value = _link(b.id, chain, chainLength, _last(b.id, chain), k);
            bytes32[] memory path = _path(b, chain);
            vm.expectRevert(Leash.NothingToDo.selector);
            vault.claim(b.id, chain, k, value, path);
        }
        Leash.Reservation memory t = vault.reservation(b.id);
        assertEq(uint256(t.left), (units - t.claimed) * PRICE);
        assertEq(vault.reserved(), t.left);
    }

    function test_what_is_left_comes_back() public {
        Chains memory b = _reserve(16, 3);
        uint256 before = vault.available(agent);
        _claim(b, 50);
        vm.expectRevert(abi.encodeWithSelector(Leash.TooEarly.selector, block.timestamp + 1 hours));
        vault.release(b.id);
        vm.warp(block.timestamp + 1 hours);
        vault.release(b.id);
        assertEq(vault.available(agent), before + (128 - 50) * PRICE);
        assertEq(vault.reserved(), 0);
        (uint256 chain, uint256 k) = _position(b, 60);
        bytes32 value = _link(b.id, chain, 16, _last(b.id, chain), k);
        bytes32[] memory path = _path(b, chain);
        vm.expectRevert(Leash.NothingToDo.selector);
        vault.claim(b.id, chain, k, value, path);
        vm.expectRevert(Leash.NothingToDo.selector);
        vault.release(b.id);
    }

    function test_the_seller_can_claim_after_expiry_until_the_release() public {
        Chains memory b = _reserve(16, 3);
        vm.warp(block.timestamp + 30 days);
        assertEq(_claim(b, 128), 128 * PRICE);
    }

    function test_the_seller_can_release_early() public {
        Chains memory b = _reserve(16, 3);
        _claim(b, 5);
        vm.prank(SELLER);
        vault.release(b.id);
        assertEq(vault.reserved(), 0);
    }

    /// @dev Claims for more than was paid. Each one is refused.
    function test_false_claims() public {
        Chains memory b = _reserve(16, 3);
        bytes32 paid = _link(b.id, 2, 16, _last(b.id, 2), 5); // chain 2, link 5
        bytes32[] memory path = _path(b, 2);
        bytes memory no = abi.encodeWithSelector(Leash.BadLink.selector);

        vm.expectRevert(no); // the same link presented as a later one
        vault.claim(b.id, 2, 6, paid, path);
        vm.expectRevert(no); // in a later chain
        vault.claim(b.id, 3, 5, paid, path);
        vm.expectRevert(no); // in a chain that does not exist
        vault.claim(b.id, 2 + 8, 5, paid, path);
        vm.expectRevert(no); // beyond the end of the chain
        vault.claim(b.id, 2, 17, paid, path);
        vm.expectRevert(no); // the public head of a chain is worth nothing
        vault.claim(b.id, 7, 0, b.tree[0][7], path);
        bytes32[] memory short = new bytes32[](2);
        (short[0], short[1]) = (path[1], path[2]);
        bytes32 inner = b.tree[1][1];
        vm.expectRevert(no); // an inner node of the tree is not the head of a chain
        vault.claim(b.id, 1, 0, inner, short);
        vm.expectRevert(no);
        vault.claim(b.id, 2, 5, paid, short);

        assertEq(vault.claim(b.id, 2, 5, paid, path), 37 * PRICE);
    }

    /// @dev The buyer makes the tree, so the hashes can also fit for a position that the stream does not have. It still pays nothing.
    function test_positions_that_do_not_exist() public {
        uint256 length = 4;
        bytes32[] memory path = new bytes32[](1);
        // the second chain of the tree has the number 2
        bytes32 id = vault.reservationId(agent, bytes32(nextNonce));
        path[0] = _leaf(id, 0, length, _last(id, 0));
        _reserveRoot(_pair(path[0], _leaf(id, 2, length, _last(id, 2))), length, 1);
        _notThere(id, 2, 1, _link(id, 2, length, _last(id, 2), 1), path);
        // link 0 would be worth the whole chain before it
        id = vault.reservationId(agent, bytes32(nextNonce));
        path[0] = _leaf(id, 0, length, _last(id, 0));
        _reserveRoot(_pair(path[0], _leaf(id, 1, length, _last(id, 1))), length, 1);
        _notThere(id, 1, 0, _link(id, 1, length, _last(id, 1), 0), path);
        // the first chain has one link more than all others
        id = vault.reservationId(agent, bytes32(nextNonce));
        path[0] = _leaf(id, 1, length, _last(id, 1));
        _reserveRoot(_pair(path[0], _leaf(id, 0, length + 1, _last(id, 0))), length, 1);
        _notThere(id, 0, length + 1, _last(id, 0), path);
        // the tree is higher or lower than the stream says
        for (uint8 height; height < 3; height += 2) {
            id = vault.reservationId(agent, bytes32(nextNonce));
            path[0] = keccak256("sibling");
            _reserveRoot(_pair(path[0], _leaf(id, 0, length, _last(id, 0))), length, height);
            _notThere(id, 0, 1, _link(id, 0, length, _last(id, 0), 1), path);
        }
    }

    function _reserveRoot(bytes32 root, uint256 length, uint8 height) private {
        uint40 expiry = uint40(block.timestamp + 1 hours);
        _do(agent, abi.encodeCall(IActions.reserveStream, (SELLER, uint80(PRICE), expiry, uint16(length), height, root)));
    }

    function _notThere(bytes32 id, uint256 chain, uint256 link, bytes32 value, bytes32[] memory path) private {
        vm.expectRevert(Leash.BadLink.selector);
        vault.claim(id, chain, link, value, path);
    }

    /// @dev Otherwise the seller could claim a second stream with the links of the first one.
    function test_an_id_is_used_once() public {
        bytes32 salt = bytes32(nextNonce);
        Chains memory b = _reserve(4, 1);
        bytes memory again = abi.encodeCall(
            Leash.reserveStream,
            (uint32(agent), salt, SELLER, uint80(PRICE), uint40(block.timestamp + 1 hours), 4, 1, b.tree[1][0])
        );
        bytes memory no = abi.encodeWithSelector(Leash.AlreadyReserved.selector, b.id);
        _refusedToAgent(again, no);
        _claim(b, 8);
        _refusedToAgent(again, no);
        vm.prank(SELLER);
        vm.expectRevert(Leash.NothingToDo.selector); // nothing is left to release
        vault.release(b.id);
    }

    function _refusedToAgent(bytes memory data, bytes memory err) private {
        vm.prank(_account(keys[address(vault)][agent]));
        (bool done, bytes memory why) = address(vault).call(data);
        assertFalse(done);
        assertEq(why, err);
    }

    function test_links_are_worth_nothing_in_another_reservation() public {
        Chains memory a = _reserve(16, 3);
        // the buyer makes the mistake of using the same secrets and the same root again
        bytes32 id = _do(
            agent,
            abi.encodeCall(
                IActions.reserveStream, (SELLER, uint80(PRICE), uint40(block.timestamp + 1 hours), 16, 3, a.tree[3][0])
            )
        );
        bytes32 value = _link(a.id, 0, 16, _last(a.id, 0), 16);
        bytes32[] memory path = _path(a, 0);
        vm.expectRevert(Leash.BadLink.selector);
        vault.claim(id, 0, 16, value, path);
    }

    function test_stopping_the_agent_does_not_change_a_stream() public {
        Chains memory b = _reserve(16, 3);
        vault.stopWithSecret(agent, bytes32(agent));
        assertEq(_claim(b, 128), 128 * PRICE);
    }

    function test_sizes_that_do_not_fit() public {
        bytes memory no = abi.encodeWithSelector(Leash.BadLimits.selector);
        _fails(agent, abi.encodeCall(IActions.reserveStream, (SELLER, 1, 0, 1, 32, 0)), no);
        _fails(agent, abi.encodeCall(IActions.reserveStream, (SELLER, 1, 0, 65535, 17, 0)), no);
        _fails(
            agent,
            abi.encodeCall(IActions.reserveStream, (SELLER, 1, 0, 0, 3, 0)),
            abi.encodeWithSelector(Leash.NothingToDo.selector)
        );
        _fails(
            agent,
            abi.encodeCall(IActions.reserveStream, (SELLER, 0, 0, 16, 3, 0)),
            abi.encodeWithSelector(Leash.NothingToDo.selector)
        );
        vm.expectRevert(abi.encodeWithSelector(Leash.NoSuchReservation.selector, bytes32(0)));
        vault.claim(0, 0, 1, 0, new bytes32[](0));
    }

    /// @dev A stream of a million units, claimed at once.
    function test_gas_of_the_largest_claims() public {
        uint256[3] memory lengths = [uint256(64), 256, 1024];
        uint256[3] memory heights = [uint256(14), 12, 10];
        for (uint256 i; i < 3; ++i) {
            (uint256 chainLength, uint256 treeHeight) = (lengths[i], heights[i]);
            // only one branch of the tree matters here, so the siblings can be anything
            bytes32 id = vault.reservationId(agent, bytes32(nextNonce));
            uint256 chain = (1 << treeHeight) - 1;
            bytes32 h = _leaf(id, chain, chainLength, _last(id, chain));
            bytes32[] memory path = new bytes32[](treeHeight);
            for (uint256 l; l < treeHeight; ++l) {
                path[l] = keccak256(abi.encode(l));
                h = _pair(path[l], h);
            }
            _do(
                agent,
                abi.encodeCall(
                    IActions.reserveStream, (SELLER, 1, uint40(block.timestamp + 1), uint16(chainLength), uint8(treeHeight), h)
                )
            );
            bytes32 last = _last(id, chain);
            uint256 g = gasleft();
            vault.claim(id, chain, chainLength, last, path);
            g -= gasleft();
            emit log_named_uint(string.concat("claim of 1,048,576 units, chain length ", vm.toString(chainLength)), g);
            assertLt(g, 250_000);
        }
        assertEq(usd.balanceOf(SELLER), 3 << 20);
    }
}
