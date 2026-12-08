// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {WhiskyProvenance} from "../src/WhiskyProvenance.sol";

contract WhiskyProvenanceTest is Test {
    WhiskyProvenance wp;

    address distillery = makeAddr("distillery");
    address warehouse = makeAddr("warehouse");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    string constant META_URI = "ipfs://bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy";
    bytes32 constant META_HASH = keccak256('{"name":"Highland Reserve 30"}');

    uint256 tagKey = 0xA11CE;
    address tag;

    function setUp() public {
        wp = new WhiskyProvenance();
        wp.setParticipant(distillery, WhiskyProvenance.Role.Distillery, "Highland Distillery");
        wp.setParticipant(warehouse, WhiskyProvenance.Role.Warehouse, "Edinburgh Bonded Warehouse");
        tag = vm.addr(tagKey);
        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
    }

    function _register() internal returns (uint256) {
        vm.prank(distillery);
        return wp.registerBottle(
            WhiskyProvenance.BottleInput("Highland Reserve 30", "Highland Distillery", 1995, 30, "Sherry", "HR30-001", tag, META_URI, META_HASH)
        );
    }

    function _sign(uint256 key, bytes32 digest) internal pure returns (bytes memory) {
        bytes32 h = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", digest));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, h);
        return abi.encodePacked(r, s, v);
    }

    function test_RegisterSetsOwnerAndTag() public {
        uint256 id = _register();
        WhiskyProvenance.Bottle memory b = wp.getBottle(id);
        assertEq(b.owner, distillery);
        assertEq(b.tag, tag);
        assertEq(wp.bottleOfTag(tag), id);
        assertEq(wp.historyLength(id), 1);
    }

    function test_OnlyDistilleryCanRegister() public {
        vm.prank(alice);
        vm.expectRevert(WhiskyProvenance.NotDistillery.selector);
        wp.registerBottle(WhiskyProvenance.BottleInput("x", "x", 1, 1, "x", "x", tag, "", bytes32(0)));
    }

    function test_TagCannotBeReused() public {
        _register();
        vm.prank(distillery);
        vm.expectRevert(WhiskyProvenance.TagAlreadyUsed.selector);
        wp.registerBottle(WhiskyProvenance.BottleInput("y", "y", 1, 1, "y", "y", tag, "", bytes32(0)));
    }

    function test_StorageFlow() public {
        uint256 id = _register();
        vm.prank(distillery);
        wp.consign(id, warehouse);

        vm.prank(alice);
        vm.expectRevert(WhiskyProvenance.NotConsignedToYou.selector);
        wp.checkIn(id, "Rack A");

        vm.startPrank(warehouse);
        wp.checkIn(id, "Rack A-3");
        wp.logEnvironment(id, 145, 65, "routine");
        wp.checkOut(id, "returned");
        vm.stopPrank();

        WhiskyProvenance.Record[] memory h = wp.getHistory(id);
        assertEq(h.length, 5);
        assertEq(uint8(h[3].kind), uint8(WhiskyProvenance.RecordKind.Environment));
        assertEq(h[3].temperatureX10, 145);
        assertEq(h[3].humidity, 65);
        assertEq(wp.getBottle(id).custodian, address(0));
    }

    function test_OnlyCustodianLogsEnvironment() public {
        uint256 id = _register();
        vm.prank(warehouse);
        vm.expectRevert(WhiskyProvenance.NotCustodian.selector);
        wp.logEnvironment(id, 150, 60, "");
    }

    function test_SaleTransfersOwnershipAndPays() public {
        uint256 id = _register();
        vm.prank(distillery);
        wp.list(id, 3 ether);

        vm.prank(alice);
        vm.expectRevert(WhiskyProvenance.WrongPrice.selector);
        wp.buy{value: 1 ether}(id);

        vm.prank(alice);
        wp.buy{value: 3 ether}(id);

        WhiskyProvenance.Bottle memory b = wp.getBottle(id);
        assertEq(b.owner, alice);
        assertFalse(b.forSale);
        assertEq(distillery.balance, 3 ether);

        WhiskyProvenance.Record[] memory h = wp.getHistory(id);
        WhiskyProvenance.Record memory last = h[h.length - 1];
        assertEq(uint8(last.kind), uint8(WhiskyProvenance.RecordKind.Sold));
        assertEq(last.actor, distillery);
        assertEq(last.counterparty, alice);
        assertEq(last.amount, 3 ether);
    }

    function test_SaleWhileInStorageKeepsCustodian() public {
        uint256 id = _register();
        vm.prank(distillery);
        wp.consign(id, warehouse);
        vm.prank(warehouse);
        wp.checkIn(id, "Vault 1");
        vm.prank(distillery);
        wp.list(id, 1 ether);
        vm.prank(alice);
        wp.buy{value: 1 ether}(id);
        assertEq(wp.getBottle(id).custodian, warehouse);
        assertEq(wp.getBottle(id).owner, alice);
    }

    function test_NonOwnerCannotListOrTransfer() public {
        uint256 id = _register();
        vm.startPrank(alice);
        vm.expectRevert(WhiskyProvenance.NotOwner.selector);
        wp.list(id, 1 ether);
        vm.expectRevert(WhiskyProvenance.NotOwner.selector);
        wp.transfer(id, bob);
        vm.stopPrank();
    }

    function test_ReportOpenedWithTagSignature() public {
        uint256 id = _register();
        vm.prank(distillery);
        wp.list(id, 1 ether);

        bytes memory sig = _sign(tagKey, wp.openedDigest(id));
        vm.prank(bob); // 누구나 제출 가능
        wp.reportOpened(id, sig);

        WhiskyProvenance.Bottle memory b = wp.getBottle(id);
        assertTrue(b.opened);
        assertFalse(b.forSale); // 개봉되면 판매 목록에서 내려감

        vm.expectRevert(WhiskyProvenance.AlreadyOpened.selector);
        wp.reportOpened(id, sig);
    }

    function test_ForgedOpenSignatureRejected() public {
        uint256 id = _register();
        bytes memory sig = _sign(0xBAD, wp.openedDigest(id));
        vm.expectRevert(WhiskyProvenance.BadSignature.selector);
        wp.reportOpened(id, sig);
    }

    function test_VerifyTagSignature() public {
        uint256 id = _register();
        bytes32 challenge = keccak256("tap-nonce-1");
        assertTrue(wp.verifyTagSignature(id, challenge, _sign(tagKey, challenge)));
        assertFalse(wp.verifyTagSignature(id, challenge, _sign(0xC10E, challenge)));
    }

    function test_OnlyAdminSetsParticipants() public {
        vm.prank(alice);
        vm.expectRevert(WhiskyProvenance.NotAdmin.selector);
        wp.setParticipant(alice, WhiskyProvenance.Role.Distillery, "fake");
    }
    // ─────────────── ERC-721 · IPFS 메타데이터 ───────────────
    function test_RegisterMintsNftToDistillery() public {
        uint256 id = _register();
        assertEq(wp.ownerOf(id), distillery);
        assertEq(wp.balanceOf(distillery), 1);
        assertEq(wp.tokenURI(id), META_URI);
        assertEq(wp.metadataHash(id), META_HASH);
        assertTrue(wp.supportsInterface(0x80ac58cd)); // ERC-721
        assertTrue(wp.supportsInterface(0x5b5e139f)); // ERC-721 Metadata
    }

    function test_TokenURIRevertsForUnknownToken() public {
        vm.expectRevert();
        wp.tokenURI(99);
    }

    function test_StandardTransferIsRecordedInHistory() public {
        uint256 id = _register();
        vm.prank(distillery);
        wp.list(id, 1 ether);

        vm.prank(distillery);
        wp.safeTransferFrom(distillery, alice, id);

        WhiskyProvenance.Bottle memory b = wp.getBottle(id);
        assertEq(b.owner, alice);
        assertEq(wp.ownerOf(id), alice);
        assertFalse(b.forSale); // 표준 전송도 판매 등록을 해제한다

        WhiskyProvenance.Record[] memory h = wp.getHistory(id);
        WhiskyProvenance.Record memory last = h[h.length - 1];
        assertEq(uint8(last.kind), uint8(WhiskyProvenance.RecordKind.Transferred));
        assertEq(last.actor, distillery);
        assertEq(last.counterparty, alice);

        // 이전 소유자는 더 이상 판매·양도할 수 없다
        vm.prank(distillery);
        vm.expectRevert(WhiskyProvenance.NotOwner.selector);
        wp.list(id, 1 ether);
    }

    function test_ApprovedOperatorTransferIsRecorded() public {
        uint256 id = _register();
        vm.prank(distillery);
        wp.approve(bob, id);
        vm.prank(bob);
        wp.transferFrom(distillery, alice, id);
        assertEq(wp.getBottle(id).owner, alice);
        WhiskyProvenance.Record[] memory h = wp.getHistory(id);
        assertEq(h[h.length - 1].actor, bob);
        assertEq(wp.getApproved(id), address(0));
    }

    function test_StrangerCannotTransferNft() public {
        uint256 id = _register();
        vm.prank(alice);
        vm.expectRevert();
        wp.transferFrom(distillery, alice, id);
    }

    function test_BuyMovesNftAndRecordsSoldOnce() public {
        uint256 id = _register();
        vm.prank(distillery);
        wp.list(id, 1 ether);
        vm.prank(alice);
        wp.buy{value: 1 ether}(id);
        assertEq(wp.ownerOf(id), alice);
        WhiskyProvenance.Record[] memory h = wp.getHistory(id);
        assertEq(h.length, 3); // 출고 · 판매 등록 · 판매 확정 (양도 기록이 중복되지 않음)
        assertEq(uint8(h[2].kind), uint8(WhiskyProvenance.RecordKind.Sold));
    }

    function test_GiftTransferMovesNft() public {
        uint256 id = _register();
        vm.prank(distillery);
        wp.transfer(id, bob);
        assertEq(wp.ownerOf(id), bob);
        assertEq(wp.getBottle(id).owner, bob);
        assertEq(wp.historyLength(id), 2);
    }
}
