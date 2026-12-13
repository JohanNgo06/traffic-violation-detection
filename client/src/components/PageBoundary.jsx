import { Component } from 'react'
import { Outlet, useLocation } from 'react-router-dom'

class RenderBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidUpdate(previousProps, previousState) {
    // Chỉ đặt lại trang bị lỗi. Giữ nguyên vòng đời các trang đang hoạt động.
    if (previousState.failed && previousProps.locationKey !== this.props.locationKey) {
      this.setState({ failed: false })
    }
  }

  render() {
    if (!this.state.failed) return this.props.children

    return (
      <section className="tv-management-page p-5" role="alert">
        <div className="tv-state-error-panel">
          <span className="tv-state-error-panel__mark" aria-hidden="true">!</span>
          <div>
            <h3>Không thể hiển thị trang này</h3>
            <p>Đã xảy ra lỗi khi hiển thị nội dung. Vui lòng thử lại.</p>
            <button
              className="tv-button tv-button-secondary mt-3"
              type="button"
              onClick={() => this.setState({ failed: false })}
            >
              Thử lại
            </button>
          </div>
        </div>
      </section>
    )
  }
}

export default function PageBoundary() {
  const location = useLocation()
  return (
    <RenderBoundary locationKey={location.key}>
      <Outlet />
    </RenderBoundary>
  )
}
