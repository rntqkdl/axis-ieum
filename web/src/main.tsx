import { StrictMode, Suspense, lazy, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FluentProvider } from "@fluentui/react-components";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./index.css";
import { AsOfContext } from "./lib/api";
import { todayInSeoul } from "./lib/schedule";
import { lightTheme } from "./lib/theme";
import { Loading, ToastProvider } from "./components/ui";
import Layout from "./components/Layout";
import RouteScroll from "./components/RouteScroll";
import Overview from "./pages/Overview";

const Programs = lazy(() => import("./pages/Programs"));
const ProgramDetail = lazy(() => import("./pages/ProgramDetail"));
const Review = lazy(() => import("./pages/Review"));
const Leads = lazy(() => import("./pages/Leads"));
const Contacts = lazy(() => import("./pages/Contacts"));
const ContactDetail = lazy(() => import("./pages/ContactDetail"));
const Content = lazy(() => import("./pages/Content"));
const Analytics = lazy(() => import("./pages/Analytics"));
const Graph = lazy(() => import("./pages/Graph"));
const Policies = lazy(() => import("./pages/Policies"));
const Onsite = lazy(() => import("./pages/Onsite"));
const Ticket = lazy(() => import("./pages/Ticket"));
const CheckIn = lazy(() => import("./pages/CheckIn"));

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false } } });

const DATE_SELECTION_KEY = "ieum.workDateSelection";

function readAsOf() {
  const today = todayInSeoul();
  try {
    const stored = localStorage.getItem(DATE_SELECTION_KEY);
    if (!stored) return today;
    const { date, selectedOn } = JSON.parse(stored);
    if (selectedOn !== today || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return today;
    const parsed = new Date(`${date}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : today;
  } catch {
    return today;
  }
}

function App() {
  const [asOf, setAsOfState] = useState(readAsOf);
  function setAsOf(value: string) {
    const today = todayInSeoul();
    const date = value || today;
    setAsOfState(date);
    // 날짜를 직접 선택한 당일에는 새 탭에서 연 체크인 화면에도 같은 날짜를 적용합니다.
    try {
      if (date === today) localStorage.removeItem(DATE_SELECTION_KEY);
      else localStorage.setItem(DATE_SELECTION_KEY, JSON.stringify({ date, selectedOn: today }));
    } catch { /* 저장 불가 시 현재 탭에만 적용 */ }
  }
  return (
    <AsOfContext.Provider value={{ asOf, setAsOf }}>
      <QueryClientProvider client={queryClient}>
        <FluentProvider theme={lightTheme} className="min-h-screen">
          <ToastProvider>
            <BrowserRouter>
              <RouteScroll />
              <Suspense fallback={<Loading label="화면을 여는 중" />}>
                <Routes>
                  <Route path="ticket/:token" element={<Ticket />} />
                  <Route path="checkin/:eventId" element={<CheckIn />} />
                  <Route element={<Layout />}>
                    <Route index element={<Overview />} />
                    <Route path="programs" element={<Programs />} />
                    <Route path="programs/:id" element={<ProgramDetail />} />
                    <Route path="review" element={<Review />} />
                    <Route path="leads" element={<Leads />} />
                    <Route path="onsite" element={<Onsite />} />
                    <Route path="contacts" element={<Contacts />} />
                    <Route path="contacts/:email" element={<ContactDetail />} />
                    <Route path="content" element={<Content />} />
                    <Route path="analytics" element={<Analytics />} />
                    <Route path="graph" element={<Graph />} />
                    <Route path="policies" element={<Policies />} />
                  </Route>
                </Routes>
              </Suspense>
            </BrowserRouter>
          </ToastProvider>
        </FluentProvider>
      </QueryClientProvider>
    </AsOfContext.Provider>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
