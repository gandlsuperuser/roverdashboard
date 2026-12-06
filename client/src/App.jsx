import React, { useState, useEffect, useCallback } from 'react';
import {
  LayoutDashboard, CalendarDays, ClipboardList, BellRing, PlugZap, Dog, Menu, X,
} from 'lucide-react';
import { api } from './api.js';
import OverviewPanel from './components/OverviewPanel.jsx';
import CalendarView from './components/CalendarView.jsx';
import BookingsView from './components/BookingsView.jsx';
import RemindersView from './components/RemindersView.jsx';
import IntegrationsView from './components/IntegrationsView.jsx';
import BookingDetailModal from './components/BookingDetailModal.jsx';

const NAV_ITEMS = [
  { id: 'calendar', label: '日历看板', icon: CalendarDays },
  { id: 'overview', label: '今日总览', icon: LayoutDashboard },
  { id: 'bookings', label: '全部订单', icon: ClipboardList },
  { id: 'reminders', label: '提醒与推送', icon: BellRing },
  { id: 'integrations', label: '账号接口对接', icon: PlugZap },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('calendar');
  const [accounts, setAccounts] = useState([]);
  const [summary, setSummary] = useState(null);
  const [health, setHealth] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [modalBooking, setModalBooking] = useState(null);
  const [modalDefaultDate, setModalDefaultDate] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalToast, setGlobalToast] = useState('');

  const refreshAll = useCallback(async () => {
    try {
      const [accRes, sumRes, healthRes] = await Promise.all([
        api.getAccounts(),
        api.getSummary(),
        api.getHealth().catch(() => null),
      ]);
      setAccounts(accRes.accounts || []);
      setSummary(sumRes);
      if (healthRes) setHealth(healthRes);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      console.error('Failed to refresh dashboard data:', err);
    }
  }, []);

  useEffect(() => {
    refreshAll();
    const timer = setInterval(refreshAll, 60000);
    return () => clearInterval(timer);
  }, [refreshAll]);

  const handleSendDigestNow = async () => {
    try {
      const res = await api.sendDigestNow();
      setGlobalToast(
        res.dispatchResult?.inAppOnly
          ? '已生成今日晨报！前往「提醒与推送」配置 Bark/Telegram/飞书即可推送到手机。'
          : `今日晨报已成功推送至 ${res.dispatchResult?.sentCount || 0} 个渠道！`
      );
      setTimeout(() => setGlobalToast(''), 4500);
      refreshAll();
    } catch (err) {
      setGlobalToast(`发送失败：${err.message}`);
      setTimeout(() => setGlobalToast(''), 4500);
    }
  };

  const pendingCount = summary?.stats?.pendingRemindersCount || 0;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col bg-white border-r border-slate-200/90 sticky top-0 h-screen shrink-0">
        <div className="p-5 border-b border-slate-100 flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
            <Dog className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-slate-900 leading-tight">Rover 聚合看板</div>
            <div className="text-[11px] text-slate-400 mt-0.5">Multi-Account Boarding Hub</div>
          </div>
        </div>

        <nav className="p-3 space-y-1 flex-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  active
                    ? 'bg-emerald-50 text-emerald-800 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`w-4 h-4 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
                  {item.label}
                </span>
                {item.id === 'reminders' && pendingCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Connected Accounts Legend */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/60 space-y-2">
          <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">已接入 Rover 账号</div>
          {accounts.map((a) => (
            <div key={a.id} className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-slate-700 truncate">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: a.color }} />
                <span className="truncate">{a.name}</span>
              </span>
              <span className="text-slate-400 font-mono text-[11px]">{a.booking_count}</span>
            </div>
          ))}
          {health && (
            <div className="pt-2 mt-2 border-t border-slate-200/70 flex items-center justify-between text-[11px]">
              <span className="text-slate-400">数据库</span>
              <span
                className={`font-semibold ${
                  health.database === 'neon-postgres'
                    ? 'text-emerald-600'
                    : health.runtime === 'vercel-serverless'
                      ? 'text-rose-600'
                      : 'text-slate-600'
                }`}
              >
                {health.database === 'neon-postgres'
                  ? 'Neon Postgres ✓'
                  : health.runtime === 'vercel-serverless'
                    ? '临时 /tmp（未持久化）'
                    : '本地 SQLite'}
              </span>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Header */}
        <header className="md:hidden sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Dog className="w-5 h-5 text-emerald-600" /> Rover 聚合看板
          </div>
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="p-2 rounded-lg text-slate-600 hover:bg-slate-100"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </header>

        {mobileMenuOpen && (
          <div className="md:hidden bg-white border-b border-slate-200 px-3 py-2 flex flex-wrap gap-1.5">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                  activeTab === item.id ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {health?.runtime === 'vercel-serverless' && health?.database !== 'neon-postgres' && health?.database !== 'libsql' && (
            <div className="mb-4 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
              <span className="font-bold">⚠️ 当前未检测到云端数据库环境变量：</span>
              Vercel 正在使用临时 <code>/tmp</code> 目录，保存的邮箱和订单一刷新就会丢失！请在 Vercel 项目的{' '}
              <b>Settings → Environment Variables</b> 添加 Neon 的 <code>DATABASE_URL</code>，然后点击 <b>Redeploy</b> 即可永久保存。
            </div>
          )}
          {globalToast && (
            <div className="mb-4 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium">
              {globalToast}
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewPanel
              summary={summary}
              onSelectBooking={(b) => {
                setModalDefaultDate(null);
                setModalBooking(b);
              }}
              onNavigate={setActiveTab}
              onSendDigestNow={handleSendDigestNow}
            />
          )}

          {activeTab === 'calendar' && (
            <CalendarView
              accounts={accounts}
              refreshTick={refreshTick}
              onSelectBooking={(b) => {
                setModalDefaultDate(null);
                setModalBooking(b);
              }}
              onCreateBooking={(dateStr) => {
                setModalDefaultDate(dateStr || null);
                setModalBooking({});
              }}
            />
          )}

          {activeTab === 'bookings' && (
            <BookingsView
              accounts={accounts}
              refreshTick={refreshTick}
              onSelectBooking={(b) => {
                setModalDefaultDate(null);
                setModalBooking(b);
              }}
              onCreateBooking={() => {
                setModalDefaultDate(null);
                setModalBooking({});
              }}
              onDataChanged={refreshAll}
            />
          )}

          {activeTab === 'reminders' && (
            <RemindersView refreshTick={refreshTick} onDataChanged={refreshAll} />
          )}

          {activeTab === 'integrations' && (
            <IntegrationsView accounts={accounts} onDataChanged={refreshAll} />
          )}
        </main>
      </div>

      {/* Booking Detail / Create Modal */}
      {modalBooking !== null && (
        <BookingDetailModal
          booking={modalBooking}
          accounts={accounts}
          defaultDate={modalDefaultDate}
          onClose={() => setModalBooking(null)}
          onSaved={refreshAll}
        />
      )}
    </div>
  );
}
