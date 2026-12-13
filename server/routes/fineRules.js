
const express = require("express");
const router = express.Router();

const FineRule = require("../models/FineRule");
const authMiddleware = require("../middleware/authMiddleware");

// GET /api/fine-rules
// Lấy danh sách tất cả mức phạt
router.get("/", authMiddleware, async (req, res) => {
    try {
        const fineRules = await FineRule.find()
            .sort({
                violationType: 1,
                vehicleType: 1
            });

        return res.status(200).json({
            message: "Lấy danh sách mức phạt thành công!",
            total: fineRules.length,
            fineRules
        });

    } catch (error) {
        console.error("Lỗi lấy danh sách mức phạt:", error);

        return res.status(500).json({
            message: "Lỗi server khi lấy danh sách mức phạt!",
            error: error.message
        });
    }
});


 // PUT /api/fine-rules/:id
 // Cập nhật mức phạt
router.put("/:id", authMiddleware, async (req, res) => {
    try {
        const { id } = req.params;
        const {
            minFine,
            maxFine,
            defaultFine,
            decreeClause
        } = req.body;

        // Kiểm tra ID
        if (!require("mongoose").Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "ID mức phạt không hợp lệ!"
            });
        }

        // Kiểm tra mức phạt
        if (
            minFine === undefined ||
            maxFine === undefined ||
            defaultFine === undefined ||
            !decreeClause
        ) {
            return res.status(400).json({
                message: "Vui lòng cung cấp đầy đủ minFine, maxFine, defaultFine và decreeClause!"
            });
        }

        // Kiểm tra kiểu dữ liệu và giá trị
        const values = [minFine, maxFine, defaultFine];

        if (values.some(value =>
            typeof value !== "number" ||
            !Number.isFinite(value) ||
            value < 0
        )) {
            return res.status(400).json({
                message: "Các mức phạt phải là số không âm hợp lệ!"
            });
        }

        // Kiểm tra khoảng tiền phạt
        if (
            minFine > maxFine ||
            defaultFine < minFine ||
            defaultFine > maxFine
        ) {
            return res.status(400).json({
                message: "Mức phạt không hợp lệ! defaultFine phải nằm trong khoảng minFine và maxFine."
            });
        }

        // Cập nhật quy tắc
        const fineRule = await FineRule.findByIdAndUpdate(
            id,
            {
                minFine,
                maxFine,
                defaultFine,
                decreeClause: decreeClause.toString().trim()
            },
            {
                new: true,
                runValidators: true
            }
        );

        if (!fineRule) {
            return res.status(404).json({
                message: "Không tìm thấy mức phạt!"
            });
        }

        return res.status(200).json({
            message: "Cập nhật mức phạt thành công!",
            fineRule
        });

    } catch (error) {
        console.error("Lỗi cập nhật mức phạt:", error);

        return res.status(500).json({
            message: "Lỗi server khi cập nhật mức phạt!",
            error: error.message
        });
    }
});


module.exports = router;
