import { createBrowserRouter, RouterProvider } from "react-router";
import { AdminLayout } from "./admin/AdminLayout";
import { EventDetailPage } from "./admin/EventDetailPage";
import { EventListPage } from "./admin/EventListPage";
import { CenteredPage, Logo } from "./components/ui";
import { GuestHome } from "./guest/GuestHome";
import { VotePage } from "./guest/VotePage";

function NotFound() {
  return (
    <CenteredPage>
      <Logo />
      <p className="text-fg-muted">페이지를 찾을 수 없어요.</p>
    </CenteredPage>
  );
}

const router = createBrowserRouter([
  // 손님 (매장 공용 폰·태블릿)
  { path: "/", element: <GuestHome /> },
  { path: "/vote", element: <VotePage /> },
  // 관리자 (열 때마다 PIN 잠금)
  {
    path: "/admin",
    element: <AdminLayout />,
    children: [
      { index: true, element: <EventListPage /> },
      { path: "events/:id", element: <EventDetailPage /> },
    ],
  },
  { path: "*", element: <NotFound /> },
]);

export function App() {
  return <RouterProvider router={router} />;
}
