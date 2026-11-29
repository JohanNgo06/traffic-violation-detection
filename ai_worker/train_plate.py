from ultralytics import YOLO

if __name__ == "__main__":
    # Nạp khung xương YOLOv11n có sẵn ở thư mục gốc
    model = YOLO("yolo11n.pt")

    # Huấn luyện model nhận diện biển số
    model.train(
        data="dataset-plate/data.yaml",
        epochs=50,               # 1.500 ảnh chạy 50 epochs mất khoảng 15-20 phút
        imgsz=640,
        batch=8,                 # An toàn cho 4GB VRAM của RTX 3050, tránh lỗi Out of Memory
        device=0,                # Chạy bằng GPU rời NVIDIA
        workers=0,               # Bắt buộc = 0 trên Windows để tránh lỗi đa luồng
        degrees=15.0,            # Tự xoay nghiêng giả lập góc camera lệch
        shear=10.0,              # Tự làm méo phối cảnh góc nhìn từ trên cao
        perspective=0.0005,
        project="runs/detect",
        name="plate_v2"          # Lưu vào thư mục riêng, không đè lên lần train cũ
    )