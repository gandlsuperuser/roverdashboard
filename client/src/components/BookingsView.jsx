import React, { useState, useEffect } from 'react';
import { Search, Plus, Trash2, Mail, Webhook, Code2, Edit3 } from 'lucide-react';
import { api } from '../api.js';

const SOURCE_BADGE = {
  imap: { label: 'IMAP 邮件', icon: Mail, cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  email_webhook: { label: '邮件 Webhook', icon: Webhook, cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  api: { label: 'REST API', icon: Code2, cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  manual: { label: '手动录入', icon: Edit3, cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const STATUS_BADGE = {
  confirmed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  completed: 'bg-slate-100 text-slate-600 border-slate-200',
  cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
};

export default function BookingsView({ accounts, refreshTick, onSelectBooking, onCreateBooking, onDataChanged }) {
  const [bookings, setBookings] = useState([]);
  const [accountId, setAccountId] = useState('all');
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    api.getBookings({ account_id: accountId, status, search })
      .then((res) => setBookings(res.bookings || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [accountId, status, search, refreshTick]);

  const hasDemo = bookings.some((b) => String(b.external_id || '').startsWith('DEMO-'));

  const handleClearDemo = async () => {
    if (!window.confirm('确定要清空所有内置示例订单吗？你真实导入的订单不会被删除。')) return;
    await api.clearDemoBookings();
    onDataChanged();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">全部聚合订单</h1>
          <p className="text-sm text-slate-500 mt-0.5">跨 3 个 Rover 账号的所有寄养订单、接送时间与照护详情</p>
        </div>
        <div className="flex items-center gap-2">
          {hasDemo && (
            <button
              onClick={handleClearDemo}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100"
            >
              <Trash2 className="w-3.5 h-3.5" /> 清空示例数据
            </button>
          )}
          <button
            onClick={() => onCreateBooking()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 shadow-2xs"
          >
            <Plus className="w-4 h-4" /> 新增订单
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center gap-3 shadow-2xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索狗狗名字、品种、主人姓名或订单编号..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
        <select
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
        >
          <option value="all">全部 Rover 账号</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
        >
          <option value="all">全部状态</option>
          <option value="confirmed">已确认</option>
          <option value="pending">待确认</option>
          <option value="completed">已完成</option>
          <option value="cancelled">已取消</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              <th className="py-3.5 px-4">狗狗 / 品种</th>
              <th className="py-3.5 px-4">所属 Rover 账号</th>
              <th className="py-3.5 px-4">主人信息</th>
              <th className="py-3.5 px-4">接狗 → 离店时间</th>
              <th className="py-3.5 px-4">今日进度</th>
              <th className="py-3.5 px-4">收益</th>
              <th className="py-3.5 px-4">来源 / 状态</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-400">正在加载订单...</td>
              </tr>
            ) : bookings.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-slate-400">没有匹配的订单</td>
              </tr>
            ) : (
              bookings.map((b) => {
                const src = SOURCE_BADGE[b.source] || SOURCE_BADGE.manual;
                const SrcIcon = src.icon;
                return (
                  <tr
                    key={b.id}
                    onClick={() => onSelectBooking(b)}
                    className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900 flex items-center gap-1.5">
                        <span>{b.dog_name}</span>
                        {Boolean(b.needs_pickup) && (
                          <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 text-[10px] font-bold">
                            🚗 自接送
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">{b.dog_breed || b.service_type}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium text-white"
                        style={{ backgroundColor: b.account_color }}
                      >
                        {b.account_name}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-slate-800 font-medium">{b.owner_name}</div>
                      <div className="text-xs text-slate-400">{b.owner_phone || '—'}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-medium text-slate-800">来：{b.start_date} {b.start_time}</div>
                      <div className="text-slate-500 mt-0.5">走：{b.end_date} {b.end_time}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      {b.today_stay?.isActive ? (
                        <span className="px-2.5 py-1 rounded-full bg-slate-900 text-white text-xs font-semibold">
                          {b.today_stay.dayLabel}
                        </span>
                      ) : b.today_stay?.dayNumber < 1 ? (
                        <span className="px-2.5 py-1 rounded-full bg-sky-50 text-sky-700 text-xs font-medium">
                          {Math.abs(b.today_stay.dayNumber - 1)} 天后来（共 {b.today_stay.totalDays} 天）
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 text-xs">
                          已结束（共 {b.today_stay?.totalDays || 1} 天）
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-slate-800">
                      ${Number(b.total_price || 0).toFixed(0)}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-col items-start gap-1">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium ${src.cls}`}>
                          <SrcIcon className="w-3 h-3" /> {src.label}
                        </span>
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${STATUS_BADGE[b.status] || STATUS_BADGE.confirmed}`}>
                          {b.status}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
