
const jwt = require("jsonwebtoken");

// Middleware kiểm tra đăng nhập
const authMiddleware = (req, res, next) => {

    try {

        // Lấy token từ Header
        const authHeader = req.headers.authorization;

        // Kiểm tra token có tồn tại không
        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                message: "Bạn chưa đăng nhập!"
            });
        }

        // Tách lấy token
        const token = authHeader.split(" ")[1];

        // Giải mã token
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        // Lưu ID người dùng vào request
        req.userId = decoded.userId;

        // Cho phép chuyển sang API tiếp theo
        next();

    } catch (error) {

        return res.status(401).json({
            message: "Token không hợp lệ hoặc đã hết hạn!"
        });

    }

};

// Xuất middleware
module.exports = authMiddleware;
