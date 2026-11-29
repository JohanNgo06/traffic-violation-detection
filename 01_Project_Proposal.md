# ĐỀ XUẤT DỰ ÁN: HỆ THỐNG PHÁT HIỆN VI PHẠM GIAO THÔNG QUA CAMERA BẰNG AI

## 1. Giới thiệu & Mục tiêu đề tài
Hệ thống hỗ trợ giám sát giao thông tự động từ dữ liệu video (`.mp4`), có khả năng phát hiện, theo dõi phương tiện và bắt các lỗi vi phạm phổ biến (vượt đèn đỏ, đi sai làn đường, chạy quá tốc độ), trích xuất biển số và gửi cảnh báo thời gian thực về trung tâm điều hành web.

## 2. Kiến trúc & Công nghệ sử dụng
* **Frontend (Client):** ReactJS, Tailwind CSS, Socket.io-client (Giao diện giám sát trực tiếp, cấu hình vùng ROI, quản lý biên bản và thống kê).
* **Backend (Server):** Node.js, ExpressJS, MongoDB, Socket.io (REST API quản lý phiên chạy, nhận Webhook vi phạm, lưu trữ dữ liệu và hình ảnh bằng chứng).
* **AI Worker:** Python, FastAPI, OpenCV, YOLOv11 (Nhận diện & tracking phương tiện, kiểm tra vi phạm theo vùng ROI, nhận diện biển số và phát luồng MJPEG Stream).

---

## 3. Bảng phân công nhiệm vụ chi tiết

| STT | Thành viên | Vai trò / Nhánh Git | Nhiệm vụ chi tiết | Sản phẩm bàn giao |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Ngô Văn Mạnh** *(Nhóm trưởng)* | **AI 1** (`main`) | • Thu thập, tiền xử lý và gán nhãn dữ liệu phương tiện, biển số.<br>• Huấn luyện model YOLOv11 nhận diện xe (`best.pt`) và biển số (`plate_best.pt`).<br>• Quản lý repo Git, tích hợp và kiểm thử toàn hệ thống. | • Trọng số `best.pt`, `plate_best.pt`<br>• Tài liệu `01_Project_Proposal.md`<br>• Bản gộp ổn định trên `main` |
| 2 | **Nguyễn Đức Mạnh** | **AI 2** (`ai-logic`) | • Xây dựng thuật toán tracking phương tiện qua từng khung hình.<br>• Viết logic kiểm tra vi phạm vượt đèn đỏ, sai làn đường, quá tốc độ theo tọa độ ROI.<br>• Cắt và lưu ảnh bằng chứng toàn cảnh (`_full.jpg`) và cận cảnh (`_crop.jpg`). | • Module `detector.py`, `rules.py`, `speed_detector.py`<br>• File cấu hình vùng ROI |
| 3 | **Thành viên 3** *(thaoyeudoi)* | **AI 3** (`ai-api`) | • Xây dựng server điều phối AI bằng FastAPI (`/start`, `/stream`, `/stop`).<br>• Phát luồng video trực tiếp (MJPEG Stream) về giao diện web.<br>• Gửi dữ liệu vi phạm qua Webhook sang Backend. | • Server `ai_worker/main.py`<br>• Tài liệu API Swagger (`/docs`) |
| 4 | **Thành viên 4** *(donguyentu)* | **Backend** (`web-backend`) | • Thiết kế cơ sở dữ liệu MongoDB (`Sessions`, `Violations`).<br>• Xây dựng REST API upload video, nhận Webhook vi phạm, duyệt/sửa biên bản và thống kê.<br>• Tích hợp Socket.io đẩy cảnh báo real-time xuống Frontend. | • Thư mục `server/`<br>• API Endpoints & Static `/uploads` |
| 5 | **Thành viên 5** | **Frontend** (`web-frontend`) | • Xây dựng giao diện Dashboard điều hành bằng ReactJS.<br>• Làm trang Giám sát trực tiếp nhận cảnh báo Socket.io, trang Quản lý vi phạm, trang Thống kê và công cụ vẽ vùng ROI. | • Thư mục `client/`<br>• Giao diện Web hoàn chỉnh |

---

## 4. Sơ đồ luồng hoạt động của hệ thống

Sơ đồ dưới đây mô tả luồng tương tác khép kín giữa 3 phân hệ **Frontend (ReactJS)**, **Backend & Storage (Node.js/MongoDB)** và **AI Worker (Python FastAPI)** từ lúc tải video lên đến khi ghi nhận vi phạm:

![Sơ đồ luồng hoạt động của hệ thống](docs/images/activity_system_flow.png)

### Mô tả ngắn gọn luồng xử lý:
1. **Khởi tạo phiên:** Người dùng tải video `.mp4` và cấu hình vùng ROI từ Frontend $\rightarrow$ Backend lưu file vào `/uploads/videos`, tạo bản ghi `Session` trong MongoDB và gọi API kích hoạt AI Worker (`POST /sessions/{id}/start`).
2. **Xử lý song song trên AI Worker:** AI đọc từng khung hình, chạy YOLOv11 nhận diện và theo dõi phương tiện, đồng thời phát luồng MJPEG Stream trực tiếp về giao diện Frontend.
3. **Bắt lỗi & Cảnh báo Real-time:** Khi phát hiện xe vi phạm, AI cắt ảnh bằng chứng lưu vào `/uploads/evidence`, đọc biển số và bắn Webhook (`POST /api/violations`) về Backend. Backend lưu bản ghi vào MongoDB và phát sự kiện qua Socket.io để Frontend cập nhật ngay lập tức.
4. **Kết thúc & Tra cứu:** Khi xử lý hết video, người dùng kiểm tra, duyệt hoặc chỉnh sửa thông tin biển số trên trang Quản lý vi phạm và xuất báo cáo thống kê.