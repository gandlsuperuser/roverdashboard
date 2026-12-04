import React, { useState, useEffect } from 'react';
import {
  Bell, Plus, Send, Trash2, CheckCircle2, XCircle, Clock, Sun, Sliders, Radio,
} from 'lucide-react';
import { api } from '../api.js';

const CHANNEL_TYPES = [
  { value: 'bark', label: 'Bark (iOS 强提醒)', hint: '填入完整 Bark 推送地址，例如 https://api.day.app/你的DeviceKey' },
  { value: 'telegram', label: 'Telegram Bot', hint: '填入 Bot Token 和你的 Chat ID' },
  { value: 'discord', label: 'Discord Webhook', hint: '频道设置 → 整合 → Webhook URL' },
  { value: 'wecom', label: '企业微信机器人', hint: '群机器人 Webhook URL' },
  { value: 'feishu', label: '飞书机器人', hint: '飞书群机器人 Webhook URL（可选签名密钥）' },
  { value: 'custom_webhook', label: '自定义 Webhook (POST JSON)', hint: '任意接收 JSON 的 HTTP Webhook URL' },
];

const LEAD_CHOICES = [
  { value: 1440, label: '提前 24 小时' },
  { value: 360, label: '提前 6 小时' },
  { value: 120, label: '提前 2 小时' },
  { value: 60, label: '提前 1 小时' },
  { value: 30, label: '提前 30 分钟' },
];

export default function RemindersView({ refreshTick, onDataChanged }) {
  const [channels, setChannels] = useState([]);
  const [settings, setSettings] = useState(null);
  const [reminders, setReminders] = useState([]);
  const [logs, setLogs] = useState([]);
  const [digestPreview, setDigestPreview] = useState(null);
  const [toast, setToast] = useState(null);

  // Add channel form
  const [showAddChannel, setShowAddChannel] = useState(false);
  const [newCh, setNewCh] = useState({ name: '', type: 'bark', config: {} });

  // Add custom reminder form
  const [showAddReminder, setShowAddReminder] = useState(false);
  const [newRem, setNewRem] = useState({
    title: '',
    message: '',
    remind_at: new Date(Date.now() + 3600000).toISOString().slice(0, 16),
  });

  const notify = (msg, ok = true) => {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 4500);
  };

  const loadAll = async () => {
    const [chRes, setRes, remRes, logRes, digRes] = await Promise.all([
      api.getChannels(),
      api.getReminderSettings(),
      api.getReminders('all'),
      api.getNotificationLogs(),
      api.getDigestPreview(),
    ]);
    setChannels(chRes.channels || []);
    setSettings(setRes.settings);
    setReminders(remRes.reminders || []);
    setLogs(logRes.logs || []);
    setDigestPreview(digRes);
  };

  useEffect(() => {
    loadAll().catch(console.error);
  }, [refreshTick]);

  const handleCreateChannel = async (e) => {
    e.preventDefault();
    try {
      await api.createChannel(newCh);
      setShowAddChannel(false);
      setNewCh({ name: '', type: 'bark', config: {} });
      notify('已新增 Webhook 推送渠道！建议点击「测试推送」验证连通性。');
      loadAll();
    } catch (err) {
      notify(err.message, false);
    }
  };

  const handleTestChannel = async (ch) => {
    try {
      const res = await api.testChannel(ch.id);
      if (res.ok) notify(`「${ch.name}」测试推送成功！`);
      else notify(`「${ch.name}」推送失败：${res.responseText}`, false);
      loadAll();
    } catch (err) {
      notify(err.message, false);
    }
  };

  const handleToggleChannel = async (ch) => {
    await api.updateChannel(ch.id, { enabled: !ch.enabled });
    loadAll();
  };

  const handleDeleteChannel = async (ch) => {
    if (!window.confirm(`确定删除推送渠道「${ch.name}」吗？`)) return;
    await api.deleteChannel(ch.id);
    loadAll();
  };

  const toggleLead = (field, val) => {
    const cur = settings[field] || [];
    const next = cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val].sort((a, b) => b - a);
    setSettings({ ...settings, [field]: next });
  };

  const handleSaveSettings = async () => {
    try {
      await api.updateReminderSettings(settings);
      notify('提醒规则已保存，并已重新计算所有未完成订单的接送提醒！');
      loadAll();
      onDataChanged();
    } catch (err) {
      notify(err.message, false);
    }
  };

  const handleSendDigestNow = async () => {
    try {
      const res = await api.sendDigestNow();
      const count = res.dispatchResult?.sentCount ?? 0;
      notify(
        res.dispatchResult?.inAppOnly
          ? '已生成今日晨报（当前未配置外部 Webhook 渠道，已记录在日志中）'
          : `今日晨报已成功推送至 ${count} 个 Webhook 渠道！`
      );
      loadAll();
    } catch (err) {
      notify(err.message, false);
    }
  };

  const handleCreateCustomReminder = async (e) => {
    e.preventDefault();
    try {
      await api.createReminder({
        type: 'custom',
        title: newRem.title,
        message: newRem.message || newRem.title,
        remind_at: new Date(newRem.remind_at).toISOString(),
      });
      setShowAddReminder(false);
      setNewRem({ title: '', message: '', remind_at: new Date(Date.now() + 3600000).toISOString().slice(0, 16) });
      notify('已添加自定义提醒！');
      loadAll();
      onDataChanged();
    } catch (err) {
      notify(err.message, false);
    }
  };

  const handleSendReminderNow = async (rem) => {
    const res = await api.sendReminderNow(rem.id);
    notify(res.status === 'sent' ? '提醒已立即推送！' : '推送失败，请查看下方推送日志', res.status === 'sent');
    loadAll();
    onDataChanged();
  };

  const handleDismissReminder = async (rem) => {
    await api.dismissReminder(rem.id);
    loadAll();
    onDataChanged();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">提醒中心 & Webhook 推送</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            后台每分钟自动巡检，到点自动推送接狗、送狗、用药及每日晨报至 Bark / Telegram / Discord / 企微 / 飞书
          </p>
        </div>
        <button
          onClick={handleSendDigestNow}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 text-white text-sm font-semibold hover:bg-amber-600 shadow-2xs"
        >
          <Sun className="w-4 h-4" /> 立即推送今日晨报
        </button>
      </div>

      {toast && (
        <div
          className={`px-4 py-3 rounded-xl border text-sm font-medium ${
            toast.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Section 1: Webhook Channels */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-emerald-600" />
            <h2 className="text-base font-semibold text-slate-900">外部消息推送渠道（Webhook）</h2>
          </div>
          <button
            onClick={() => setShowAddChannel(!showAddChannel)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" /> 添加推送渠道
          </button>
        </div>

        {showAddChannel && (
          <form onSubmit={handleCreateChannel} className="p-5 bg-slate-50/80 border-b border-slate-200 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">渠道名称 *</label>
                <input
                  required
                  value={newCh.name}
                  onChange={(e) => setNewCh({ ...newCh, name: e.target.value })}
                  placeholder="例如：我的 iPhone Bark / Telegram 群"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">推送平台 *</label>
                <select
                  value={newCh.type}
                  onChange={(e) => setNewCh({ ...newCh, type: e.target.value, config: {} })}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  {CHANNEL_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Dynamic config fields */}
            {newCh.type === 'bark' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Bark 推送地址 *</label>
                  <input
                    required
                    value={newCh.config.url || ''}
                    onChange={(e) => setNewCh({ ...newCh, config: { ...newCh.config, url: e.target.value } })}
                    placeholder="https://api.day.app/YourDeviceKey"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">分组名称（可选）</label>
                  <input
                    value={newCh.config.group || ''}
                    onChange={(e) => setNewCh({ ...newCh, config: { ...newCh.config, group: e.target.value } })}
                    placeholder="Rover Dashboard"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>
            )}

            {newCh.type === 'telegram' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Bot Token *</label>
                  <input
                    required
                    value={newCh.config.bot_token || ''}
                    onChange={(e) => setNewCh({ ...newCh, config: { ...newCh.config, bot_token: e.target.value } })}
                    placeholder="123456:ABC-DEF1234..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Chat ID *</label>
                  <input
                    required
                    value={newCh.config.chat_id || ''}
                    onChange={(e) => setNewCh({ ...newCh, config: { ...newCh.config, chat_id: e.target.value } })}
                    placeholder="例如：987654321"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
            )}

            {['discord', 'wecom', 'feishu', 'custom_webhook'].includes(newCh.type) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className={newCh.type === 'feishu' || newCh.type === 'custom_webhook' ? '' : 'sm:col-span-2'}>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Webhook URL *</label>
                  <input
                    required
                    value={newCh.config.webhook_url || ''}
                    onChange={(e) => setNewCh({ ...newCh, config: { ...newCh.config, webhook_url: e.target.value } })}
                    placeholder="https://..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-mono"
                  />
                </div>
                {newCh.type === 'feishu' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">签名校验密钥 Secret（可选）</label>
                    <input
                      value={newCh.config.secret || ''}
                      onChange={(e) => setNewCh({ ...newCh, config: { ...newCh.config, secret: e.target.value } })}
                      placeholder="若飞书机器人开启了签名校验请填写"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-mono"
                    />
                  </div>
                )}
                {newCh.type === 'custom_webhook' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Authorization Header（可选）</label>
                    <input
                      value={newCh.config.auth_header || ''}
                      onChange={(e) => setNewCh({ ...newCh, config: { ...newCh.config, auth_header: e.target.value } })}
                      placeholder="Bearer your-token"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-mono"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center gap-2">
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700">
                保存渠道
              </button>
              <button
                type="button"
                onClick={() => setShowAddChannel(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs"
              >
                取消
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-slate-100">
          {channels.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">
              尚未添加外部推送渠道。点击右上角「添加推送渠道」，支持 Bark、Telegram、Discord、企业微信、飞书及自定义 Webhook。
            </div>
          ) : (
            channels.map((ch) => (
              <div key={ch.id} className="px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={Boolean(ch.enabled)}
                    onChange={() => handleToggleChannel(ch)}
                    className="w-4 h-4 accent-emerald-600 rounded"
                  />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900">{ch.name}</span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-medium uppercase">
                        {ch.type}
                      </span>
                      {ch.last_test_status === 'success' && (
                        <span className="text-[11px] text-emerald-600 inline-flex items-center gap-0.5">
                          <CheckCircle2 className="w-3.5 h-3.5" /> 测试通过
                        </span>
                      )}
                      {ch.last_test_status === 'failed' && (
                        <span className="text-[11px] text-rose-600 inline-flex items-center gap-0.5">
                          <XCircle className="w-3.5 h-3.5" /> 上次失败
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400 font-mono mt-0.5 truncate max-w-md">
                      {ch.config?.url || ch.config?.webhook_url || (ch.config?.chat_id ? `Chat ID: ${ch.config.chat_id}` : '')}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleTestChannel(ch)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100"
                  >
                    <Send className="w-3.5 h-3.5" /> 测试推送
                  </button>
                  <button
                    onClick={() => handleDeleteChannel(ch)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Section 2: Automatic Rules & Daily Digest */}
      {settings && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Sliders className="w-4 h-4 text-indigo-600" /> 自动提醒触发规则
            </div>

            <div>
              <div className="text-xs font-medium text-slate-600 mb-2">接狗前自动提醒（Drop-off）</div>
              <div className="flex flex-wrap gap-2">
                {LEAD_CHOICES.map((c) => {
                  const active = (settings.dropoff_lead_minutes || []).includes(c.value);
                  return (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => toggleLead('dropoff_lead_minutes', c.value)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                        active
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-600 mb-2">送狗/离店前自动提醒（Pick-up）</div>
              <div className="flex flex-wrap gap-2">
                {LEAD_CHOICES.map((c) => {
                  const active = (settings.pickup_lead_minutes || []).includes(c.value);
                  return (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => toggleLead('pickup_lead_minutes', c.value)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-4">
              <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={settings.daily_digest_enabled}
                  onChange={(e) => setSettings({ ...settings, daily_digest_enabled: e.target.checked })}
                  className="w-4 h-4 accent-emerald-600"
                />
                每日定时发送「在店狗狗晨报」
              </label>
              <input
                type="time"
                value={settings.daily_digest_time}
                onChange={(e) => setSettings({ ...settings, daily_digest_time: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm"
              />
            </div>

            <button
              onClick={handleSaveSettings}
              className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800"
            >
              保存提醒规则并刷新队列
            </button>
          </div>

          {/* Daily Digest Preview */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 font-semibold text-slate-900">
                <Sun className="w-4 h-4 text-amber-500" /> 今日晨报推送内容预览
              </div>
              <span className="text-[11px] text-slate-400">每天 {settings.daily_digest_time} 自动发送</span>
            </div>
            <pre className="flex-1 p-4 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-700 whitespace-pre-wrap font-mono leading-relaxed overflow-y-auto max-h-64">
              {digestPreview ? `${digestPreview.title}\n\n${digestPreview.message}` : '加载中...'}
            </pre>
          </div>
        </div>
      )}

      {/* Section 3: Reminders Queue & Delivery Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Queue */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2 font-semibold text-slate-900 text-sm">
              <Bell className="w-4 h-4 text-amber-500" /> 提醒任务队列（{reminders.length}）
            </div>
            <button
              onClick={() => setShowAddReminder(!showAddReminder)}
              className="text-xs font-semibold text-emerald-600 hover:text-emerald-700"
            >
              + 手动新建提醒
            </button>
          </div>

          {showAddReminder && (
            <form onSubmit={handleCreateCustomReminder} className="p-4 bg-slate-50 border-b border-slate-200 space-y-2.5">
              <input
                required
                value={newRem.title}
                onChange={(e) => setNewRem({ ...newRem, title: e.target.value })}
                placeholder="提醒标题（例如：下午 3 点带 Max 去打疫苗）"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
              />
              <div className="flex gap-2">
                <input
                  type="datetime-local"
                  required
                  value={newRem.remind_at}
                  onChange={(e) => setNewRem({ ...newRem, remind_at: e.target.value })}
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                />
                <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold">
                  添加
                </button>
              </div>
            </form>
          )}

          <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
            {reminders.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">暂无提醒记录</div>
            ) : (
              reminders.map((r) => (
                <div key={r.id} className="px-5 py-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                          r.status === 'pending'
                            ? 'bg-amber-100 text-amber-800'
                            : r.status === 'sent'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {r.status}
                      </span>
                      <span className="text-xs font-semibold text-slate-900 truncate">{r.title}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5">
                      <Clock className="w-3 h-3" /> {new Date(r.remind_at).toLocaleString()}
                    </div>
                  </div>
                  {r.status === 'pending' && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => handleSendReminderNow(r)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-semibold hover:bg-emerald-100"
                      >
                        立即推
                      </button>
                      <button
                        onClick={() => handleDismissReminder(r)}
                        className="px-2 py-1 rounded-lg text-slate-400 hover:bg-slate-100 text-[11px]"
                      >
                        忽略
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Delivery Logs */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 font-semibold text-slate-900 text-sm">
            Webhook 推送历史日志（最近 50 条）
          </div>
          <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
            {logs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">暂无推送日志</div>
            ) : (
              logs.map((l) => (
                <div key={l.id} className="px-5 py-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 truncate">{l.title}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        l.status === 'success' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {l.status === 'success' ? '成功' : '失败'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    渠道：{l.channel_name} ({l.channel_type}) · {l.created_at}
                  </div>
                  {l.response_text && (
                    <div className="text-[10px] text-slate-400 font-mono mt-0.5 truncate">{l.response_text}</div>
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
