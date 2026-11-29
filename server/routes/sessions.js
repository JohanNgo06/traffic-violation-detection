
const express = require("express");
const router = express.Router();

const multer = require("multer");
const ffmpeg = require("fluent-ffmpeg");
const ffmpegInstaller = require("@ffmpeg-installer/ffmpeg");
const ffprobePath = require("ffprobe-static").path;

const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const VideoSession = require("../models/VideoSession");
const Violation = require("../models/Violation");
const authMiddleware = require("../middleware/authMiddleware");
const axios = require("axios");
const AI_WORKER_URL =
    process.env.AI_WORKER_URL || "http://localhost:8000";

// ==========================================
// 1. CẤU HÌNH ĐƯỜNG DẪN FFMPEG VÀ FFPROBE
// ==========================================

ffmpeg.setFfmpegPath(ffmpegInstaller.path);
ffmpeg.setFfprobePath(ffprobePath);

// Đường dẫn thư mục uploads nằm ngang hàng với server
const uploadDir = path.resolve(__dirname, "../../uploads");

const videoDir = path.join(uploadDir, "videos");
const frameDir = path.join(uploadDir, "frames");

// Tự động tạo thư mục nếu chưa tồn tại
fs.mkdirSync(videoDir, { recursive: true });
fs.mkdirSync(frameDir, { recursive: true });

// ==========================================
// 2. CẤU HÌNH MULTER
// ==========================================

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, videoDir);
    },

    filename: function (req, file, cb) {
        const uniqueName =
            Date.now() +
            "-" +
            crypto.randomBytes(6).toString("hex") +
            ".mp4";

        cb(null, uniqueName);
    }
});

const upload = multer({
    storage: storage,

    fileFilter: function (req, file, cb) {
        const ext = path.extname(file.originalname).toLowerCase();

        if (ext !== ".mp4" || file.mimetype !== "video/mp4") {
            return cb(new Error("Chỉ được upload video định dạng MP4!"));
        }

        cb(null, true);
    },

    limits: {
        fileSize: 500 * 1024 * 1024 // Giới hạn 500MB
    }
});

// ==========================================
// 3. HÀM CẮT ẢNH ĐẠI DIỆN TẠI GIÂY THỨ 1
// ==========================================

function extractFirstFrame(videoPath, imagePath) {
    return new Promise((resolve, reject) => {
        ffmpeg(videoPath)
            .seekInput(1)
            .frames(1)
            .outputOptions([
                "-q:v 2"
            ])
            .output(imagePath)
            .on("end", () => {
                resolve();
            })
            .on("error", (err) => {
                reject(err);
            })
            .run();
    });
}

// ==========================================
// 4. HÀM LẤY KÍCH THƯỚC VIDEO BẰNG FFPROBE
// ==========================================

function getVideoDimensions(videoPath) {
    return new Promise((resolve, reject) => {
        ffmpeg.ffprobe(videoPath, (err, metadata) => {
            if (err) {
                return reject(err);
            }

            const videoStream = metadata.streams.find(
                stream => stream.codec_type === "video"
            );

            if (!videoStream) {
                return reject(new Error("Không tìm thấy luồng video!"));
            }

            resolve({
                width: videoStream.width,
                height: videoStream.height
            });
        });
    });
}

// ==========================================
// 5. POST /api/sessions/upload
// Upload video, cắt ảnh và lưu MongoDB
// ==========================================

router.post(
    "/upload",
    authMiddleware,
    (req, res, next) => {
        upload.single("video")(req, res, (err) => {
            if (err) {
                return res.status(400).json({
                    message: err.message
                });
            }

            next();
        });
    },
    async (req, res) => {
        let videoPath = null;
        let imagePath = null;

        try {
            // Kiểm tra video
            if (!req.file) {
                return res.status(400).json({
                    message: "Vui lòng chọn video MP4!"
                });
            }

            videoPath = req.file.path;

            // Lấy tiêu đề video
            const title = req.body.title || req.file.originalname;

            // Tạo tên ảnh từ tên video
            const imageName =
                path.parse(req.file.filename).name + ".jpg";

            imagePath = path.join(frameDir, imageName);

            // Cắt một khung hình tại giây thứ 1
            await extractFirstFrame(videoPath, imagePath);

            // Lấy chiều rộng và chiều cao video gốc
            const dimensions = await getVideoDimensions(videoPath);

            // Tạo VideoSession và lưu vào MongoDB
            const session = await VideoSession.create({
                userId: req.userId,
                title: title,

                videoUrl: `/uploads/videos/${req.file.filename}`,

                firstFrameUrl: `/uploads/frames/${imageName}`,

                width: dimensions.width,
                height: dimensions.height,

                status: "pending"
            });

            // Trả kết quả về Frontend
            return res.status(201).json({
                message: "Upload video thành công!",
                session
            });

        } catch (error) {
            console.error("Lỗi upload video:", error);

            // Xóa file nếu xử lý thất bại
            if (videoPath && fs.existsSync(videoPath)) {
                fs.unlinkSync(videoPath);
            }

            if (imagePath && fs.existsSync(imagePath)) {
                fs.unlinkSync(imagePath);
            }

            return res.status(500).json({
                message: "Không thể xử lý video!",
                error: error.message
            });
        }
    }
);

// ==========================================
// 6. PUT /api/sessions/:id/config
// Cập nhật cấu hình ROI
// ==========================================

router.put("/:id/config", authMiddleware, async (req, res) => {
    try {
        const { roiConfig } = req.body;

        if (!roiConfig) {
            return res.status(400).json({
                message: "Vui lòng cung cấp roiConfig!"
            });
        }

        // Chỉ cập nhật video thuộc người dùng đang đăng nhập
        const session = await VideoSession.findOneAndUpdate(
            {
                _id: req.params.id,
                userId: req.userId
            },
            {
                $set: {
                    roiConfig: roiConfig
                }
            },
            {
                new: true,
                runValidators: true
            }
        );

        if (!session) {
            return res.status(404).json({
                message: "Không tìm thấy video hoặc bạn không có quyền truy cập!"
            });
        }

        return res.status(200).json({
            message: "Cập nhật cấu hình ROI thành công!",
            session
        });

    } catch (error) {
        console.error("Lỗi cập nhật ROI:", error);

        return res.status(500).json({
            message: "Không thể cập nhật cấu hình ROI!",
            error: error.message
        });
    }
});

// ==========================================
// 7. GET /api/sessions
// Lấy danh sách video của người dùng
// ==========================================

router.get("/", authMiddleware, async (req, res) => {
    try {
        const sessions = await VideoSession.find({
            userId: req.userId
        })
            .sort({ createdAt: -1 });

        return res.status(200).json({
            message: "Lấy danh sách video thành công!",
            sessions
        });

    } catch (error) {
        console.error("Lỗi lấy danh sách video:", error);

        return res.status(500).json({
            message: "Không thể lấy danh sách video!",
            error: error.message
        });
    }
});

// ==========================================
// 8. DELETE /api/sessions/:id
// Xóa video và các bản ghi vi phạm liên quan
// ==========================================

router.delete("/:id", authMiddleware, async (req, res) => {
    try {
        // Tìm và xóa video thuộc người dùng hiện tại
        const session = await VideoSession.findOneAndDelete({
            _id: req.params.id,
            userId: req.userId
        });

        if (!session) {
            return res.status(404).json({
                message: "Không tìm thấy video hoặc bạn không có quyền xóa!"
            });
        }

        // Xóa tất cả bản ghi vi phạm thuộc video này
        await Violation.deleteMany({
            sessionId: session._id,
            userId: req.userId
        });

        return res.status(200).json({
            message: "Xóa video và dữ liệu vi phạm thành công!"
        });

    } catch (error) {
        console.error("Lỗi xóa video:", error);

        return res.status(500).json({
            message: "Không thể xóa video!",
            error: error.message
        });
    }
});

// ==========================================
// 10. POST /api/sessions/:id/start
// Gửi yêu cầu bắt đầu xử lý video sang AI Worker
// ==========================================

router.post("/:id/start", authMiddleware, async (req, res) => {

    try {

        // Tìm video thuộc người dùng hiện tại

        const session = await VideoSession.findOne({
            _id: req.params.id,
            userId: req.userId
        });

        if (!session) {
            return res.status(404).json({
                message: "Không tìm thấy video"
            });
        }

        // Kiểm tra video đã có cấu hình ROI chưa

        if (!session.roiConfig ||
            Object.keys(session.roiConfig).length === 0) {

            return res.status(400).json({
                message: "Vui lòng cấu hình ROI trước khi chạy"
            });
        }

        // Kiểm tra file video

        const videoPath = path.resolve(
            __dirname,
            "../../",
            "." + session.videoUrl
        );

        if (!fs.existsSync(videoPath)) {
            return res.status(404).json({
                message: "Không tìm thấy file video"
            });
        }

        // Gửi yêu cầu sang Python FastAPI

        const workerResponse = await axios.post(
            `${AI_WORKER_URL}/start`,
            {
                sessionId: session._id.toString(),
                videoPath: videoPath,
                roiConfig: session.roiConfig
            },
            {
                timeout: 15000
            }
        );

        // Lấy streamUrl từ Python

        const streamUrl = workerResponse.data.streamUrl;

        if (!streamUrl) {
            return res.status(502).json({
                message: "AI Worker không trả về streamUrl"
            });
        }

        // Cập nhật trạng thái video

        session.status = "processing";
        await session.save();

        return res.status(200).json({
            message: "Bắt đầu xử lý video thành công",
            streamUrl: streamUrl,
            session
        });

    } catch (error) {

        console.error("Start video error:", error.message);

        return res.status(500).json({
            message: "Không thể bắt đầu xử lý video",
            error: error.response?.data || error.message
        });

    }

});


// ==========================================
// 11. POST /api/sessions/:id/stop
// Gửi yêu cầu dừng xử lý video sang AI Worker
// ==========================================

router.post("/:id/stop", authMiddleware, async (req, res) => {

    try {

        // Tìm video thuộc người dùng hiện tại

        const session = await VideoSession.findOne({
            _id: req.params.id,
            userId: req.userId
        });

        if (!session) {
            return res.status(404).json({
                message: "Không tìm thấy video"
            });
        }

        // Gửi yêu cầu dừng sang Python FastAPI

        const workerResponse = await axios.post(
            `${AI_WORKER_URL}/stop`,
            {
                sessionId: session._id.toString()
            },
            {
                timeout: 15000
            }
        );

        // Cập nhật trạng thái video

        session.status = "pending";
        await session.save();

        return res.status(200).json({
            message: "Đã gửi yêu cầu dừng xử lý video",
            workerResponse: workerResponse.data,
            session
        });

    } catch (error) {

        console.error("Stop video error:", error.message);

        return res.status(500).json({
            message: "Không thể dừng xử lý video",
            error: error.response?.data || error.message
        });

    }

});

// ==========================================
// 9. EXPORT ROUTER
// ==========================================

module.exports = router;
