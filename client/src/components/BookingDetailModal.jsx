import React, { useState, useEffect } from 'react';
import { X, BellPlus, Trash2, Save, Dog, Calendar, DollarSign, Pill, Utensils, FileText } from 'lucide-react';
import { api } from '../api.js';

const SERVICE_TYPES = ['Boarding', 'Doggy Day Care', 'Drop-In Visits', 'House Sitting', 'Dog Walking', 'Meet & Greet'];
const STATUS_OPTIONS = [
  { value: 'confirmed', label: '已确认' },
  { value: 'pending', label: '待确认' },
  { value: 'completed', label: '已完成' },
  { value: 'cancelled', label: '已取消' },
];

export default function BookingDetailModal({ booking, accounts, defaultDate, onClose, onSaved }) {
  const isNew = !booking?.id;
  const [form, setForm] = useState({
    account_id: booking?.account_id || accounts[0]?.id || 1,
    dog_name: booking?.dog_name || '',
    dog_breed: booking?.dog_breed || '',
    dog_age: booking?.dog_age || '',
    dog_weight: booking?.dog_weight || '',
    owner_name: booking?.owner_name || '',
    owner_phone: booking?.owner_phone || '',
    service_type: booking?.service_type || 'Boarding',
    status: booking?.status || 'confirmed',
    start_date: booking?.start_date || defaultDate || new Date().toISOString().slice(0, 10),
    start_time: booking?.start_time || '09:00',
    end_date: booking?.end_date || defaultDate || new Date().toISOString().slice(0, 10),
    end_time: booking?.end_time || '18:00',
    total_price: booking?.total_price ?? 0,
    feeding_notes: booking?.feeding_notes || '',
    medication_notes: booking?.medication_notes || '',
    special_notes: booking?.special_notes || '',
    needs_pickup: Boolean(booking?.needs_pickup),
  });

  const [saving, setSaving] = useState(false);
  const [showCareReminder, setShowCareReminder] = useState(false);
  const [careForm, setCareForm] = useState({
    title: booking?.dog_name ? `💊 ${booking.dog_name} 照护/喂药提醒` : '',
    message: '',
    remind_at: new Date(Date.now() + 3600000).toISOString().slice(0, 16),
  });
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (isNew) {
        await api.createBooking(form);
      } else {
        await api.updateBooking(booking.id, form);
      }
      onSaved();
      onClose();
    } catch (err) {
      setNotice(`保存失败：${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(`确定要删除 ${form.dog_name} 的订单吗？`)) return;
    await api.deleteBooking(booking.id);
    onSaved();
    onClose();
  };

  const handleAddCareReminder = async (e) => {
    e.preventDefault();
    try {
      await api.createReminder({
        booking_id: booking.id,
        account_id: form.account_id,
        type: 'care',
        title: careForm.title,
        message: careForm.message || careForm.title,
        remind_at: new Date(careForm.remind_at).toISOString(),
      });
      setNotice('已添加自定义照护提醒！到期将自动推送到你的 Webhook 渠道。');
      setShowCareReminder(false);
      onSaved();
    } catch (err) {
      setNotice(`添加提醒失败：${err.message}`);
    }
  };

  const totalDays = (() => {
    if (!form.start_date || !form.end_date) return 1;
    const diff = Math.round((new Date(`${form.end_date}T00:00:00`) - new Date(`${form.start_date}T00:00:00`)) / 86400000) + 1;
    return Math.max(1, diff);
  })();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <Dog className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                {isNew ? '新增 Rover 寄养订单' : `${booking.dog_name} · 订单详情`}
              </h2>
              <p className="text-xs text-slate-500">
                共 {totalDays} 天{booking?.dayLabel ? ` · 当前查看：${booking.dayLabel}` : ''}
                {booking?.external_id ? ` · 编号 ${booking.external_id}` : ''}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-5">
          {notice && (
            <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
              {notice}
            </div>
          )}

          {/* Account & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">所属 Rover 账号 *</label>
              <select
                value={form.account_id}
                onChange={(e) => setForm({ ...form, account_id: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">服务类型</label>
              <select
                value={form.service_type}
                onChange={(e) => setForm({ ...form, service_type: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {SERVICE_TYPES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">订单状态</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {STATUS_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Dog & Owner */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">狗狗名字 *</label>
              <input
                required
                value={form.dog_name}
                onChange={(e) => setForm({ ...form, dog_name: e.target.value })}
                placeholder="例如：Max"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">品种 / 体型</label>
              <input
                value={form.dog_breed}
                onChange={(e) => setForm({ ...form, dog_breed: e.target.value })}
                placeholder="例如：Golden Retriever"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">狗主人姓名</label>
              <input
                value={form.owner_name}
                onChange={(e) => setForm({ ...form, owner_name: e.target.value })}
                placeholder="例如：Sarah Jenkins"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">联系电话 / Rover 号码</label>
              <input
                value={form.owner_phone}
                onChange={(e) => setForm({ ...form, owner_phone: e.target.value })}
                placeholder="(512) 555-0100"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {/* Schedule & Price */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <Calendar className="w-4 h-4 text-emerald-600" />
                接狗 & 送狗时间（保存后自动生成接送提醒）
              </div>
              <label className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-orange-50 border border-orange-200 text-xs font-semibold text-orange-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.needs_pickup)}
                  onChange={(e) => setForm({ ...form, needs_pickup: e.target.checked })}
                  className="accent-orange-600"
                />
                🚗 需要我们自己上门接送
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-[11px] text-slate-500 mb-1">入住日期 *</label>
                <input
                  type="date"
                  required
                  value={form.start_date}
                  onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">来狗时间段</label>
                <input
                  type="text"
                  value={form.start_time}
                  onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                  placeholder="09:30-10:30"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-[11px] text-slate-500 mb-1">离店日期 *</label>
                <input
                  type="date"
                  required
                  value={form.end_date}
                  onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">接走时间段</label>
                <input
                  type="text"
                  value={form.end_time}
                  onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                  placeholder="17:00-18:00"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1 flex items-center gap-1">
                  <DollarSign className="w-3 h-3" /> 收益 (USD)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={form.total_price}
                  onChange={(e) => setForm({ ...form, total_price: parseFloat(e.target.value) || 0 })}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Care Notes */}
          <div className="space-y-3">
            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-1">
                <Utensils className="w-3.5 h-3.5 text-amber-500" /> 喂食说明
              </label>
              <input
                value={form.feeding_notes}
                onChange={(e) => setForm({ ...form, feeding_notes: e.target.value })}
                placeholder="例如：早晚各 1.5 杯干粮，自带罐头"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-1">
                <Pill className="w-3.5 h-3.5 text-rose-500" /> 用药提醒
              </label>
              <input
                value={form.medication_notes}
                onChange={(e) => setForm({ ...form, medication_notes: e.target.value })}
                placeholder="例如：晚饭后半片 Apoquel（无则留空）"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-1">
                <FileText className="w-3.5 h-3.5 text-slate-500" /> 性格与特别注意事项
              </label>
              <textarea
                rows={2}
                value={form.special_notes}
                onChange={(e) => setForm({ ...form, special_notes: e.target.value })}
                placeholder="散步习惯、睡觉位置、过敏项、是否怕雷等..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {/* Raw email snippet if parsed from email */}
          {booking?.raw_email_snippet && (
            <details className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <summary className="text-xs font-medium text-slate-600 cursor-pointer">
                查看原始 Rover 邮件摘要（{booking.raw_email_subject || '无标题'}）
              </summary>
              <pre className="mt-2 text-[11px] text-slate-600 whitespace-pre-wrap font-mono max-h-40 overflow-y-auto">
                {booking.raw_email_snippet}
              </pre>
            </details>
          )}

          {/* Quick Add Custom Care Reminder */}
          {!isNew && (
            <div className="pt-2 border-t border-slate-100">
              {!showCareReminder ? (
                <button
                  type="button"
                  onClick={() => setShowCareReminder(true)}
                  className="inline-flex items-center gap-2 text-xs font-medium text-indigo-600 hover:text-indigo-700"
                >
                  <BellPlus className="w-4 h-4" /> 为 {form.dog_name} 添加一条定时提醒（喂药 / 遛狗 / 沟通）
                </button>
              ) : (
                <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-3">
                  <div className="text-xs font-semibold text-indigo-900">新建自定义提醒</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      value={careForm.title}
                      onChange={(e) => setCareForm({ ...careForm, title: e.target.value })}
                      placeholder="提醒标题"
                      className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs"
                    />
                    <input
                      type="datetime-local"
                      value={careForm.remind_at}
                      onChange={(e) => setCareForm({ ...careForm, remind_at: e.target.value })}
                      className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                  <input
                    value={careForm.message}
                    onChange={(e) => setCareForm({ ...careForm, message: e.target.value })}
                    placeholder="推送详情（可选）"
                    className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleAddCareReminder}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700"
                    >
                      确认添加提醒
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCareReminder(false)}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 text-xs"
                    >
                      取消
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-between pt-4 border-t border-slate-100">
            <div>
              {!isNew && (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="w-4 h-4" /> 删除订单
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-60"
              >
                <Save className="w-4 h-4" /> {saving ? '保存中...' : '保存订单'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
