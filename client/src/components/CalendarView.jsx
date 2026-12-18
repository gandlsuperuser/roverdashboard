import React, { useState, useEffect, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Plus, Calendar as CalIcon, Clock } from 'lucide-react';
import { api } from '../api.js';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function formatDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function CalendarView({ accounts, refreshTick, onSelectBooking, onCreateBooking }) {
  const todayStr = useMemo(() => formatDate(new Date()), []);
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());
  const [accountFilter, setAccountFilter] = useState('all');
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [calendarData, setCalendarData] = useState({ days: {}, bookings: [] });
  const [loading, setLoading] = useState(false);

  const gridDates = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startOffset = firstOfMonth.getDay();
    const gridStart = new Date(viewYear, viewMonth, 1 - startOffset);
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      cells.push({
        dateStr: formatDate(d),
        dayNum: d.getDate(),
        inMonth: d.getMonth() === viewMonth,
        isToday: formatDate(d) === todayStr,
      });
    }
    return cells;
  }, [viewYear, viewMonth, todayStr]);

  useEffect(() => {
    const start = gridDates[0].dateStr;
    const end = gridDates[gridDates.length - 1].dateStr;
    setLoading(true);
    api.getCalendar(start, end, accountFilter)
      .then((data) => setCalendarData(data))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [gridDates, accountFilter, refreshTick]);

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setSelectedDate(todayStr);
  };

  const selectedDayItems = calendarData.days?.[selectedDate] || [];

  const openBookingById = (item) => {
    const full = (calendarData.bookings || []).find((b) => b.id === item.booking_id);
    onSelectBooking({ ...(full || item), id: item.booking_id, dayLabel: item.dayLabel });
  };

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            {viewYear} 年 {viewMonth + 1} 月
          </h1>
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs">
            <button onClick={prevMonth} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="上个月">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button onClick={goToday} className="px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg">
              今天
            </button>
            <button onClick={nextMonth} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="下个月">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          {loading && <span className="text-xs text-slate-400">加载中...</span>}
        </div>

        {/* Account Filter Pills + Add Button */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setAccountFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
              accountFilter === 'all'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            全部账号 ({accounts.length})
          </button>
          {accounts.map((acc) => (
            <button
              key={acc.id}
              onClick={() => setAccountFilter(String(acc.id))}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                accountFilter === String(acc.id)
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: acc.color }} />
              {acc.name}
            </button>
          ))}
          <button
            onClick={() => onCreateBooking(selectedDate)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 shadow-2xs"
          >
            <Plus className="w-3.5 h-3.5" /> 新增订单
          </button>
        </div>
      </div>

      {/* Calendar + Selected Day Sidebar */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Month Grid */}
        <div className="xl:col-span-9 bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-x-auto">
          <div className="min-w-[820px]">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/80">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-2.5 text-center text-xs font-semibold text-slate-500">
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
            {gridDates.map((cell) => {
              const dogs = calendarData.days?.[cell.dateStr] || [];
              const isSelected = selectedDate === cell.dateStr;

              return (
                <div
                  key={cell.dateStr}
                  onClick={() => setSelectedDate(cell.dateStr)}
                  className={`min-h-[150px] p-2 flex flex-col cursor-pointer transition-colors ${
                    !cell.inMonth ? 'bg-slate-50/60 text-slate-400' : 'bg-white'
                  } ${isSelected ? 'ring-2 ring-inset ring-emerald-500 bg-emerald-50/20' : 'hover:bg-slate-50/70'}`}
                >
                  {/* Day number + headcount */}
                  <div className="flex items-center justify-between px-0.5 mb-1.5">
                    <span
                      className={`w-6 h-6 rounded-full text-xs font-semibold flex items-center justify-center ${
                        cell.isToday
                          ? 'bg-emerald-600 text-white'
                          : cell.inMonth
                            ? 'text-slate-700'
                            : 'text-slate-400'
                      }`}
                    >
                      {cell.dayNum}
                    </span>
                    {dogs.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                        {dogs.length} 只
                      </span>
                    )}
                  </div>

                  {/* Dog pills — expand cell naturally so EVERY booking is visible without clipping */}
                  <div className="space-y-1.5 flex-1">
                    {dogs.map((dog) => (
                      <button
                        key={`${cell.dateStr}-${dog.booking_id}`}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openBookingById(dog);
                        }}
                        className="w-full text-left px-2 py-1.5 rounded-lg border text-[11px] leading-snug transition-transform hover:scale-[1.01] flex flex-col gap-0.5 shadow-2xs"
                        style={{
                          borderLeftWidth: '4px',
                          borderLeftColor: dog.needs_pickup ? '#ea580c' : dog.account_color,
                          borderColor: dog.needs_pickup ? '#fdba74' : '#e2e8f0',
                          backgroundColor: dog.needs_pickup && (dog.isDropoffDay || dog.isPickupDay)
                            ? '#fff7ed'
                            : dog.isDropoffDay
                              ? '#ecfdf5'
                              : dog.isPickupDay
                                ? '#fff1f2'
                                : '#f8fafc',
                        }}
                      >
                        {/* Row 1: Full dog name + self-pickup indicator */}
                        <div className="flex items-center gap-1 font-semibold text-slate-900 text-[11px] leading-tight break-words">
                          {dog.needs_pickup && <span title="需要我们自己上门接送">🚗</span>}
                          <span>{dog.dog_name}</span>
                        </div>
                        {/* Row 2: Day badge + real drop-off / pick-up time window */}
                        <div className="flex flex-wrap items-center gap-1 mt-0.5">
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-800 text-white text-[9px] font-bold">
                            第{dog.dayNumber}/{dog.totalDays}天
                          </span>
                          {dog.needs_pickup && !dog.isDropoffDay && !dog.isPickupDay && (
                            <span className="px-1 py-0.5 rounded bg-orange-100 text-orange-800 text-[9px] font-bold">
                              自接送
                            </span>
                          )}
                          {dog.isDropoffDay && (
                            <span className={`text-[10px] font-bold whitespace-nowrap ${dog.needs_pickup ? 'text-orange-700' : 'text-emerald-700'}`}>
                              {dog.needs_pickup
                                ? (dog.start_time ? `去接 ${dog.start_time}` : '今日去接')
                                : (dog.start_time ? `来 ${dog.start_time}` : '今日来')}
                            </span>
                          )}
                          {dog.isPickupDay && (
                            <span className={`text-[10px] font-bold whitespace-nowrap ${dog.needs_pickup ? 'text-orange-700' : 'text-rose-600'}`}>
                              {dog.needs_pickup
                                ? (dog.end_time ? `送回 ${dog.end_time}` : '今日送回')
                                : (dog.end_time ? `走 ${dog.end_time}` : '今日走')}
                            </span>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          </div>
        </div>

        {/* Selected Date Detail Panel */}
        <div className="xl:col-span-3 xl:sticky xl:top-6 bg-white rounded-2xl border border-slate-200/90 shadow-2xs flex flex-col overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
            <div>
              <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <CalIcon className="w-4 h-4 text-emerald-600" />
                {selectedDate}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                当日在店 {selectedDayItems.length} 只狗狗
              </div>
            </div>
            <button
              onClick={() => onCreateBooking(selectedDate)}
              className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
              title="在该日期新增订单"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-3 flex-1 overflow-y-auto max-h-[680px]">
            {selectedDayItems.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">
                这一天暂无寄养狗狗
              </div>
            ) : (
              selectedDayItems.map((item) => (
                <div
                  key={item.booking_id}
                  onClick={() => openBookingById(item)}
                  className="p-3.5 rounded-xl border border-slate-200 hover:border-emerald-300 hover:shadow-xs cursor-pointer transition-all space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.account_color }}
                      />
                      <span className="font-bold text-sm text-slate-900 truncate">{item.dog_name}</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white text-[11px] font-bold shrink-0">
                      {item.dayLabel}
                    </span>
                  </div>

                  <div className="text-xs text-slate-500">
                    {item.account_name} · {item.owner_name}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {item.needs_pickup && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-100 text-orange-800 font-bold">
                        🚗 需上门接送
                      </span>
                    )}
                    {item.isDropoffDay && (
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold ${item.needs_pickup ? 'bg-orange-100 text-orange-800' : 'bg-emerald-100 text-emerald-800'}`}>
                        <Clock className="w-3 h-3" /> {item.needs_pickup ? (item.start_time ? `今日 ${item.start_time} 去接` : '今日去接') : (item.start_time ? `今日 ${item.start_time} 入住` : '今日入住')}
                      </span>
                    )}
                    {item.isPickupDay && (
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold ${item.needs_pickup ? 'bg-orange-100 text-orange-800' : 'bg-rose-100 text-rose-800'}`}>
                        <Clock className="w-3 h-3" /> {item.needs_pickup ? (item.end_time ? `今日 ${item.end_time} 送回` : '今日送回') : (item.end_time ? `今日 ${item.end_time} 离店` : '今日离店')}
                      </span>
                    )}
                    {!item.isDropoffDay && !item.isPickupDay && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                        寄养中（{item.start_date} → {item.end_date}）
                      </span>
                    )}
                  </div>

                  {item.medication_notes && item.medication_notes !== '无' && (
                    <div className="text-[11px] text-rose-700 bg-rose-50 px-2 py-1 rounded-lg">
                      💊 {item.medication_notes}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
