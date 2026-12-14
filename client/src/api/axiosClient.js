import axios from "axios";
import { requestTimeout } from "./requestTimeout.js";
import { authSignal, clearAuth, getToken } from "../utils/authStorage.js";
import { API_BASE_URL, isMockMode, requireApi } from "./apiConfig.js";

const axiosClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

function isPasswordRequest(config) {
  return config.method === "post" &&
    (config.url === "/auth/login" || config.url === "/auth/register");
}

axiosClient.interceptors.request.use((config) => {
  const isAuth = isPasswordRequest(config);
  if (isMockMode && !isAuth && !["get", "head", "options"].includes(config.method)) {
    throw new Error("Chế độ mô phỏng không hỗ trợ ghi dữ liệu lên máy chủ.");
  }

  requireApi(config);
  if (!config.timeout) config.timeout = requestTimeout(config.method, config.url);
  config.authSignal = authSignal();
  if (config.method === "get") {
    if (!config.signal) config.signal = config.authSignal;
    else if (AbortSignal.any) config.signal = AbortSignal.any([config.signal, config.authSignal]);
  }

  const token = isAuth ? null : getToken();
  config.headers.delete("Authorization");
  if (token) config.headers.Authorization = `Bearer ${token}`;

  if (config.data instanceof FormData) {
    delete config.headers["Content-Type"];
  }

  return config;
}, (error) => { throw error; }, { synchronous: true });

function staleSession(config) {
  if (!config?.authSignal) return false;
  if (config.authSignal.aborted) return true;
  if (isPasswordRequest(config)) return false;
  const token = getToken();
  return config.headers.Authorization !== (token ? `Bearer ${token}` : undefined);
}

axiosClient.interceptors.response.use(
  (response) => {
    if (staleSession(response.config)) throw new axios.CanceledError();
    return response;
  },
  (error) => {
    const config = error.config ?? error.response?.config;
    if (staleSession(config)) return Promise.reject(new axios.CanceledError());

    const status = error.response?.status;
    if (status === 401 && config?.authSignal && config.headers.Authorization) {
      clearAuth();

      if (window.location.pathname !== "/login") {
        window.location.assign("/login");
      }
    }

    // Không đưa nội dung máy chủ phản chiếu (thông tin đăng nhập, stack...) vào UI.
    if (error.response) {
      if (status === 401 && config?.url === "/auth/login") {
        error.message = "Email hoặc mật khẩu không chính xác.";
      } else if (status === 409 && config?.url === "/auth/register") {
        error.message = "Email đã được sử dụng.";
      } else if (status === 403) {
        error.message = "Tài khoản không có quyền thực hiện thao tác này.";
      } else if (status === 429) {
        error.message = "Quá nhiều yêu cầu. Vui lòng thử lại sau.";
      } else if (status >= 500) {
        error.message = "Máy chủ đang gặp sự cố. Vui lòng thử lại sau.";
      } else {
        error.message = "Yêu cầu không thành công. Vui lòng kiểm tra lại.";
      }
    } else if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
      error.message = config?.method === "get"
        ? "Đã hết thời gian chờ tải dữ liệu. Vui lòng thử lại."
        : "Chưa xác nhận được kết quả trên máy chủ. Hãy kiểm tra trước khi gửi lại.";
    } else if (error.request) {
      error.message =
        "Không thể kết nối máy chủ. Vui lòng kiểm tra kết nối mạng.";
    }

    return Promise.reject(error);
  },
);

export default axiosClient;
