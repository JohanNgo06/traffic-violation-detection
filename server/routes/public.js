
const express = require("express");
const router = express.Router();

const Vehicle = require("../models/Vehicle");
const Violation = require("../models/Violation");

// GET /api/public/lookup?plate=29E38797
// Tra cứu thông tin phương tiện công khai, không cần đăng nhập
router.get("/lookup", async (req, res) => {
    try {
        const { plate } = req.query;

        if (!plate || !plate.trim()) {
            return res.status(400).json({
                message: "Vui lòng cung cấp biển số xe!"
            });
        }

        // Chuẩn hóa biển số
        const normalizedPlate = plate
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, "");

        // Tìm phương tiện theo biển số
        const vehicle = await Vehicle.findOne({
            normalizedPlate
        }).select(
            "displayPlate normalizedPlate vehicleType violationCount totalFineAmount lastViolationAt"
        );

        if (!vehicle) {
            return res.status(404).json({
                message: "Không tìm thấy thông tin phương tiện!"
            });
        }

        // Lấy danh sách vi phạm hợp lệ, không hiển thị vi phạm bị từ chối
        const violations = await Violation.find({
            vehicleId: vehicle._id,
            normalizedPlate: vehicle.normalizedPlate,
            status: { $ne: "REJECTED" }
        })
            .select(
                "violationType timestampInVideo fullImageUrl cropImageUrl plateImageUrl fineAmount decreeClause status createdAt"
            )
            .sort({ createdAt: -1 });

        return res.status(200).json({
            message: "Tra cứu phương tiện thành công!",
            vehicle: {
                plate: vehicle.displayPlate,
                vehicleType: vehicle.vehicleType,
                totalViolations: violations.length,
                totalFineAmount: violations.reduce(
                    (total, violation) => total + (violation.fineAmount || 0),
                    0
                ),
                lastViolationAt: vehicle.lastViolationAt
            },
            violations
        });

    } catch (error) {
        console.error("Lỗi tra cứu phương tiện:", error);

        return res.status(500).json({
            message: "Lỗi server khi tra cứu phương tiện!",
            error: error.message
        });
    }
});

module.exports = router;
