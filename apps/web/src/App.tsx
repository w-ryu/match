import { createBrowserRouter, RouterProvider } from "react-router";
import { AdminLayout } from "./admin/AdminLayout";
import { EventDetailPage } from "./admin/EventDetailPage";
import { EventListPage } from "./admin/EventListPage";
import { CenteredPage, DiamondDivider, Logo } from "./components/ui";
import { JoinPage } from "./guest/JoinPage";
import { VotePage } from "./guest/VotePage";

function Home() {
  return (
    <CenteredPage>
      <Logo size="lg" />
      <p className="font-script text-4xl text-gold-300">매치로 가까워졌어요</p>
      <DiamondDivider className="w-48" />
      <p className="text-sm text-fg-muted">매장에 있는 QR 코드로 입장해 주세요.</p>
    </CenteredPage>
  );
}

function NotFound() {
  return (
    <CenteredPage>
      <Logo />
      <p className="text-fg-muted">페이지를 찾을 수 없어요.</p>
    </CenteredPage>
  );
}

const router = createBrowserRouter([
  { path: "/", element: <Home /> },
  { path: "/e/:entryCode", element: <JoinPage /> },
  { path: "/vote", element: <VotePage /> },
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
