import { createPortal } from 'react-dom'

// 오버레이(모달·시트·전체화면 로딩)를 앱 컨테이너(.user-layout — relative, 100dvh, max-width 480px) 바로 아래로 옮긴다.
// 페이지 안의 스크롤·positioned 조상과 상관없이 `absolute inset-0` 이 480px 앱 화면 전체를 덮게 하기 위함 —
// `fixed` 는 데스크톱에서 480px 밖까지 덮으므로 쓰지 않는다. 레이아웃 밖(테스트 등)에서는 제자리에 렌더한다.
export default function LayoutPortal({ children }) {
  const target = typeof document !== 'undefined' ? document.querySelector('.user-layout') : null
  return target ? createPortal(children, target) : children
}
