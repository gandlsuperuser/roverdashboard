import React from 'react';
import {
  Dog, LogIn, LogOut, Bell, DollarSign, Clock, Pill, Utensils, ArrowRight, Send,
} from 'lucide-react';

export default function OverviewPanel({ summary, onSelectBooking, onNavigate, onSendDigestNow }) {
  if (!summary) {
    return <div className="p-8 text-slate-400 text-sm">正在加载今日概览...</div>;
  }

  const { stats, todayDogs = [], arrivingTomorrow = [], upcomingReminders = [], date } = summary;

  const kpis = [
    {
      label: '今日在店狗狗',
      value: `${stats.inHouseCount} 只`,
      sub: '跨 3 个 Rover 账号聚合',
      icon: Dog,
      tone: 'bg-emerald-50 text-emerald-700 border-emerald-200/70',
    },
    {
      label: '今日待接狗（入住）',
      value: `${stats.arrivingTodayCount} 只`,
      sub: '请核对来狗时间',
      icon: LogIn,
      tone: 'bg-sky-50 text-sky-700 border-sky-200/70',
    },
    {
      label: '今日待送狗（离店）',
      value: `${stats.leavingTodayCount} 只`,
      sub: '提前打包牵引绳与粮',
      icon: LogOut,
      tone: 'bg-rose-50 text-rose-700 border-rose-200/70',
    },
    {
      label: '待触发提醒',
      value: `${stats.pendingRemindersCount} 条`,
      sub: '自动推送至 Webhook',
      icon: Bell,
      tone: 'bg-amber-50 text-amber-700 border-amber-200/70',
    },
    {
      label: '本月订单总额',
      value: `$${Number(stats.monthRevenue || 0).toLocaleString()}`,
      sub: '已确认订单汇总',
      icon: DollarSign,
      tone: 'bg-indigo-50 text-indigo-700 border-indigo-200/70',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">今日寄养总览</h1>
          <p className="text-sm text-slate-500 mt-0.5">日期：{date} · 实时聚合全部 Rover 账号订单与提醒</p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            onClick={onSendDigestNow}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 shadow-2xs"
          >
            <Send className="w-4 h-4 text-emerald-600" /> 立即推送今日晨报
          </button>
          <button
            onClick={() => onNavigate('calendar')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 shadow-2xs"
          >
            打开日历看板 <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-medium text-slate-500">{k.label}</span>
                <div className={`w-8 h-8 rounded-xl border flex items-center justify-center ${k.tone}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-bold text-slate-900">{k.value}</div>
              <div className="text-[11px] text-slate-400 mt-1">{k.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Today's Dogs */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">今日在店狗狗（{todayDogs.length} 只）</h2>
              <p className="text-xs text-slate-500">清晰标注每只狗是第几天来，点击卡片查看或编辑详细照护备注</p>
            </div>
          </div>

          {todayDogs.length === 0 ? (
            <div className="p-10 text-center text-slate-400 text-sm">
              今天暂无在店狗狗，可以在「日历看板」或「账号接口对接」中导入订单。
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {todayDogs.map((dog) => (
                <div
                  key={dog.id}
                  onClick={() => onSelectBooking({ ...dog, dayLabel: dog.stay.dayLabel })}
                  className="p-5 hover:bg-slate-50/80 cursor-pointer transition-colors"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span
                        className="w-3 h-12 rounded-full shrink-0 mt-0.5"
                        style={{ backgroundColor: dog.account_color }}
                      />
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-bold text-slate-900">{dog.dog_name}</span>
                          {Boolean(dog.needs_pickup) && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-100 text-orange-800 border border-orange-200">
                              🚗 需上门接送
                            </span>
                          )}
                          {dog.dog_breed && (
                            <span className="text-xs text-slate-500">({dog.dog_breed})</span>
                          )}
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-medium text-white"
                            style={{ backgroundColor: dog.account_color }}
                          >
                            {dog.account_name}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-900 text-white">
                            {dog.stay.dayLabel}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>主人：{dog.owner_name}</span>
                          <span>周期：{dog.start_date} {dog.start_time} → {dog.end_date} {dog.end_time}</span>
                          <span>服务：{dog.service_type}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {dog.stay.isDropoffDay && (
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-semibold">
                          今日 {dog.start_time} 来狗
                        </span>
                      )}
                      {dog.stay.isPickupDay && (
                        <span className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 text-xs font-semibold">
                          今日 {dog.end_time} 离店
                        </span>
                      )}
                    </div>
                  </div>

                  {(dog.feeding_notes || (dog.medication_notes && dog.medication_notes !== '无')) && (
                    <div className="mt-3 pl-6 flex flex-wrap gap-3 text-xs">
                      {dog.feeding_notes && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-200/60">
                          <Utensils className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span>{dog.feeding_notes}</span>
                        </div>
                      )}
                      {dog.medication_notes && dog.medication_notes !== '无' && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-900 border border-rose-200/60">
                          <Pill className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                          <span>{dog.medication_notes}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right column: Upcoming reminders + Tomorrow arriving */}
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Bell className="w-4 h-4 text-amber-500" /> 即将触发的提醒
              </h2>
              <button
                onClick={() => onNavigate('reminders')}
                className="text-xs font-medium text-emerald-600 hover:text-emerald-700"
              >
                管理提醒 →
              </button>
            </div>
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {upcomingReminders.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">暂无待触发提醒</div>
              ) : (
                upcomingReminders.map((r) => (
                  <div key={r.id} className="px-5 py-3.5">
                    <div className="text-xs font-semibold text-slate-800">{r.title}</div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-1">
                      <Clock className="w-3 h-3" />
                      <span>{new Date(r.remind_at).toLocaleString()}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <h2 className="text-sm font-semibold text-slate-900">明日即将到店（{arrivingTomorrow.length} 只）</h2>
            </div>
            <div className="divide-y divide-slate-100">
              {arrivingTomorrow.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">明天暂无新狗入住</div>
              ) : (
                arrivingTomorrow.map((b) => (
                  <div
                    key={b.id}
                    onClick={() => onSelectBooking(b)}
                    className="px-5 py-3.5 hover:bg-slate-50 cursor-pointer flex items-center justify-between"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: b.account_color }} />
                        {b.dog_name}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">{b.account_name} · {b.owner_name}</div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-sky-50 text-sky-700 text-xs font-semibold">
                      明日 {b.start_time}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
