
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const dotenv = require("dotenv");
const path = require("path");
const http = require("http");
const { Server } = require("socket.io");

dotenv.config();

const app = express();

// Tạo HTTP Server
const server = http.createServer(app);

// Khởi tạo Socket.IO
const io = new Server(server, {
    cors: {
        origin: "http://localhost:5173",
        methods: ["GET", "POST", "PUT", "DELETE"]
    }
});

// Cho phép Frontend truy cập Backend
app.use(cors({
    origin: "http://localhost:5173",
    methods: ["GET", "POST", "PUT", "DELETE"],
    credentials: true
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Chia sẻ thư mục uploads
app.use(
    "/uploads",
    express.static(path.join(__dirname, "../uploads"))
);

// Lưu io để các routes có thể sử dụng
app.set("io", io);

// Xử lý kết nối Socket.IO
io.on("connection", (socket) => {
    console.log("Client đã kết nối Socket.IO:", socket.id);

    socket.on("join_room", (userId) => {
        if (!userId) return;

        socket.join(userId.toString());

        console.log(
            `Socket ${socket.id} đã tham gia phòng ${userId}`
        );
    });

    socket.on("disconnect", () => {
        console.log("Client đã ngắt kết nối:", socket.id);
    });
});

// Import routes
const authRoutes = require("./routes/auth");
const sessionRoutes = require("./routes/sessions");
const violationRoutes = require("./routes/violations");

// Khai báo API
app.use("/api/auth", authRoutes);
app.use("/api/sessions", sessionRoutes);
app.use("/api/violations", violationRoutes);

// Kết nối MongoDB và chạy Server
const PORT = process.env.PORT || 5000;

mongoose.connect(process.env.MONGO_URI)
    .then(() => {
        console.log("MongoDB connected successfully!");

        server.listen(PORT, () => {
            console.log(`Server running at http://localhost:${PORT}`);
        });
    })
    .catch((error) => {
        console.error("MongoDB connection error:", error);
    });
