import React, { useState } from 'react';
import {
  Mail, Key, RefreshCw, Check, Copy, Plug, Sparkles, Code2, Send, Save, ShieldCheck,
} from 'lucide-react';
import { api } from '../api.js';

const SAMPLE_ROVER_EMAIL = {
  subject: 'Your Rover Boarding booking with Sarah Jenkins for Rocky is confirmed!',
  text: `Hi there,

Your Rover Boarding booking is confirmed!

Booking ID: RVR88421
Service: Dog Boarding
Owner: Sarah Jenkins
Phone: (512) 555-0199
Pet: Rocky (Shiba Inu)
Drop-off: Dec 06, 2026 at 10:30 AM
Pick-up: Dec 10, 2026 at 5:00 PM
Your Earnings: $280.00

Feeding Notes: 1 cup dry kibble morning and evening, no chicken treats.
Medication: Half tablet allergy pill with dinner.
Special Notes: Friendly with calm dogs, loves morning walks around the block.`,
};

const IMAP_PRESETS = [
  { label: 'Gmail', host: 'imap.gmail.com', port: 993 },
  { label: 'Outlook / Hotmail', host: 'outlook.office365.com', port: 993 },
  { label: 'iCloud', host: 'imap.mail.me.com', port: 993 },
  { label: 'QQ 邮箱', host: 'imap.qq.com', port: 993 },
];

export default function IntegrationsView({ accounts, onDataChanged }) {
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState({});
  const [copiedKey, setCopiedKey] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [toast, setToast] = useState(null);
  const [debugReport, setDebugReport] = useState(null);

  // Email parser tester state
  const [testAccountId, setTestAccountId] = useState(() => accounts[0]?.id || 1);
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [parsedResult, setParsedResult] = useState(null);
  const [parsing, setParsing] = useState(false);

  // Selected account for API docs snippet
  const [docAccountKey, setDocAccountKey] = useState(() => accounts[0]?.account_key || 'rover-1');
  const docAccount = accounts.find((a) => a.account_key === docAccountKey) || accounts[0];
  const baseUrl = typeof window !== 'undefined' ? window.location.origin.replace(':5173', ':3456') : 'http://localhost:3456';

  const notify = (msg, ok = true) => {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 5000);
  };

  const copyText = (text, label) => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(label);
    setTimeout(() => setCopiedKey(''), 2000);
  };

  const startEdit = (acc) => {
    setEditingId(acc.id);
    setDraft({
      name: acc.name,
      email: acc.email || '',
      color: acc.color,
      imap_enabled: Boolean(acc.imap_enabled),
      imap_host: acc.imap_host || 'imap.gmail.com',
      imap_port: acc.imap_port || 993,
      imap_user: acc.imap_user || acc.email || '',
      imap_password: '',
      imap_mailbox: acc.imap_mailbox || 'INBOX',
    });
  };

  const saveAccount = async (id) => {
    setBusyId(id);
    try {
      await api.updateAccount(id, draft);
      setEditingId(null);
      notify('账号配置已保存！');
      onDataChanged();
    } catch (err) {
      notify(err.message, false);
    } finally {
      setBusyId(null);
    }
  };

  const handleTestImap = async (id) => {
    setBusyId(id);
    try {
      const payload = editingId === id ? draft : {};
      const res = await api.testImap(id, payload);
      notify(res.message, res.ok);
    } catch (err) {
      notify(err.message, false);
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncImap = async (id) => {
    setBusyId(id);
    try {
      const res = await api.syncImap(id);
      const sampleText =
        res.skippedSamples?.length > 0 && res.imported === 0 && res.updated === 0
          ? `（示例跳过邮件：${res.skippedSamples.map((s) => `「${s.subject}」-${s.reason}`).join('；')}）`
          : '';
      notify(`${res.message || '同步完成！'}${sampleText}`, true);
      onDataChanged();
    } catch (err) {
      notify(`同步失败：${err.message}`, false);
      onDataChanged();
    } finally {
      setBusyId(null);
    }
  };

  const handleDebugImap = async (acc) => {
    setBusyId(acc.id);
    try {
      const res = await api.debugImap(acc.id);
      setDebugReport({ accountName: acc.name, ...res });
    } catch (err) {
      notify(`诊断失败：${err.message}`, false);
    } finally {
      setBusyId(null);
    }
  };

  const handleRotateKey = async (id) => {
    if (!window.confirm('重置 API Key 后，旧密钥将立即失效。确定继续？')) return;
    await api.rotateAccountKey(id);
    notify('API Key 已重置！');
    onDataChanged();
  };

  const handlePreviewParse = async (commit = false) => {
    if (!emailSubject && !emailBody) {
      notify('请先粘贴 Rover 邮件内容，或点击「填入示例邮件」', false);
      return;
    }
    setParsing(true);
    try {
      const res = await api.parseEmailPreview({
        subject: emailSubject,
        text: emailBody,
        account_id: Number(testAccountId || accounts[0]?.id),
        commit,
      });
      setParsedResult(res.parsed);
      if (commit) {
        notify(`已成功${res.action === 'created' ? '新增' : '更新'}订单：${res.booking.dog_name}！并已自动生成接送提醒。`);
        onDataChanged();
      }
    } catch (err) {
      notify(err.message, false);
    } finally {
      setParsing(false);
    }
  };

  const emailWebhookCurl = `curl -X POST "${baseUrl}/api/integrations/email-webhook" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${docAccount?.api_key || 'YOUR_API_KEY'}" \\
  -d '{
    "subject": "Your Rover Boarding booking with Sarah for Rocky is confirmed!",
    "text": "Booking ID: RVR88421\\nOwner: Sarah Jenkins\\nPet: Rocky (Shiba Inu)\\nDrop-off: Dec 06, 2026 at 10:30 AM\\nPick-up: Dec 10, 2026 at 5:00 PM\\nYour Earnings: $280.00"
  }'`;

  const jsonPushCurl = `curl -X POST "${baseUrl}/api/integrations/accounts/${docAccount?.account_key || 'rover-1'}/bookings" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${docAccount?.api_key || 'YOUR_API_KEY'}" \\
  -d '{
    "external_id": "RVR-2026-001",
    "dog_name": "Buddy",
    "dog_breed": "Labrador",
    "owner_name": "Alex Morgan",
    "service_type": "Boarding",
    "start_date": "2026-12-08",
    "start_time": "10:00",
    "end_date": "2026-12-12",
    "end_time": "17:00",
    "total_price": 260,
    "feeding_notes": "早晚各 2 杯",
    "medication_notes": "无"
  }'`;

  const appsScriptSnippet = `// 在每个 Rover 对应的 Gmail 中打开 script.google.com，新建脚本并设置每 5 分钟定时触发
function syncRoverEmailsToDashboard() {
  const WEBHOOK_URL = "${baseUrl}/api/integrations/email-webhook"; // 若部署在公网请替换为公网域名或 Cloudflare Tunnel
  const API_KEY = "${docAccount?.api_key || 'YOUR_API_KEY'}";
  const threads = GmailApp.search('from:rover.com newer_than:2d -label:RoverSynced');
  let label = GmailApp.getUserLabelByName('RoverSynced') || GmailApp.createLabel('RoverSynced');

  threads.forEach(thread => {
    thread.getMessages().forEach(msg => {
      UrlFetchApp.fetch(WEBHOOK_URL, {
        method: 'post',
        contentType: 'application/json',
        headers: { 'X-API-Key': API_KEY },
        payload: JSON.stringify({
          subject: msg.getSubject(),
          from: msg.getFrom(),
          text: msg.getPlainBody(),
          message_id: msg.getId(),
          date: msg.getDate().toISOString()
        }),
        muteHttpExceptions: true
      });
    });
    thread.addLabel(label);
  });
}`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">3 账号对接 & 开放接口</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          每个 Rover 账号支持 3 种接入方式：IMAP 邮箱自动拉取、邮件转发 Webhook（Gmail Apps Script / Zapier / Make）、标准 JSON Push API
        </p>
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

      {/* 3 Rover Account Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {accounts.map((acc) => {
          const isEditing = editingId === acc.id;
          const busy = busyId === acc.id;

          return (
            <div key={acc.id} className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col">
              <div className="h-1.5" style={{ backgroundColor: acc.color }} />
              <div className="p-5 flex-1 flex flex-col gap-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-full" style={{ backgroundColor: acc.color }} />
                      <h3 className="font-bold text-slate-900">{acc.name}</h3>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      ID: <code className="font-mono text-slate-700">{acc.account_key}</code> · {acc.booking_count} 单
                    </div>
                  </div>
                  {!isEditing && (
                    <button
                      onClick={() => startEdit(acc)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    >
                      配置邮箱
                    </button>
                  )}
                </div>

                {/* API Key box */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                    <span className="inline-flex items-center gap-1"><Key className="w-3 h-3" /> 专属 X-API-Key</span>
                    <button
                      onClick={() => handleRotateKey(acc.id)}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      重置密钥
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <code className="flex-1 text-[11px] font-mono text-slate-800 truncate bg-white px-2 py-1 rounded border border-slate-200">
                      {acc.api_key}
                    </code>
                    <button
                      onClick={() => copyText(acc.api_key, acc.account_key)}
                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                      title="复制 API Key"
                    >
                      {copiedKey === acc.account_key ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Edit IMAP / Account form */}
                {isEditing ? (
                  <div className="space-y-3 text-xs border-t border-slate-100 pt-3">
                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2">
                        <label className="text-[11px] text-slate-500">账号显示名</label>
                        <input
                          value={draft.name}
                          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                          className="w-full mt-0.5 rounded-lg border border-slate-200 px-2.5 py-1.5"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-500">标识色</label>
                        <input
                          type="color"
                          value={draft.color}
                          onChange={(e) => setDraft({ ...draft, color: e.target.value })}
                          className="w-full h-8 mt-0.5 rounded-lg border border-slate-200 p-0.5 cursor-pointer"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[11px] font-semibold text-slate-600">IMAP 邮箱快速预设</span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {IMAP_PRESETS.map((p) => (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => setDraft({ ...draft, imap_host: p.host, imap_port: p.port })}
                            className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-medium text-slate-700"
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2">
                        <label className="text-[11px] text-slate-500">IMAP 服务器</label>
                        <input
                          value={draft.imap_host}
                          onChange={(e) => setDraft({ ...draft, imap_host: e.target.value })}
                          className="w-full mt-0.5 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-500">端口</label>
                        <input
                          type="number"
                          value={draft.imap_port}
                          onChange={(e) => setDraft({ ...draft, imap_port: Number(e.target.value) })}
                          className="w-full mt-0.5 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-500">邮箱账号 (Gmail / Outlook 等)</label>
                      <input
                        value={draft.imap_user}
                        onChange={(e) => setDraft({ ...draft, imap_user: e.target.value, email: e.target.value })}
                        placeholder="your.rover@gmail.com"
                        className="w-full mt-0.5 rounded-lg border border-slate-200 px-2.5 py-1.5"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-500">
                        应用专用密码 / 授权码 (App Password){acc.has_imap_password ? '（已保存，留空不修改）' : ''}
                      </label>
                      <input
                        type="password"
                        value={draft.imap_password}
                        onChange={(e) => setDraft({ ...draft, imap_password: e.target.value })}
                        placeholder="xxxx xxxx xxxx xxxx"
                        className="w-full mt-0.5 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={draft.imap_enabled}
                        onChange={(e) => setDraft({ ...draft, imap_enabled: e.target.checked })}
                        className="accent-emerald-600"
                      />
                      启用每 15 分钟后台自动同步 IMAP 邮件
                    </label>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        onClick={() => saveAccount(acc.id)}
                        disabled={busy}
                        className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
                      >
                        <Save className="w-3.5 h-3.5" /> 保存
                      </button>
                      <button
                        onClick={() => handleTestImap(acc.id)}
                        disabled={busy}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                      >
                        测连接
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="px-2.5 py-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 mt-auto">
                    <div className="text-xs space-y-1 text-slate-600">
                      <div className="flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-slate-400" />
                        <span className="truncate">{acc.imap_user || acc.email || '未绑定邮箱'}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>
                          IMAP 自动拉取：{acc.imap_enabled ? '已开启 (15m)' : '未开启'}
                          {acc.has_imap_password ? ' · 已配密码' : ''}
                        </span>
                      </div>
                      {acc.last_sync_message && (
                        <div className="text-[11px] text-slate-500 bg-slate-50 px-2.5 py-1.5 rounded-lg">
                          最近同步：{acc.last_sync_message}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleSyncImap(acc.id)}
                        disabled={busy || !acc.has_imap_password}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                        立即同步 IMAP
                      </button>
                      <button
                        onClick={() => handleDebugImap(acc)}
                        disabled={busy || !acc.has_imap_password}
                        className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-40"
                      >
                        诊断邮件
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Diagnostic Report Panel */}
      {debugReport && (
        <div className="bg-white rounded-2xl border border-amber-300 shadow-2xs overflow-hidden">
          <div className="px-5 py-3.5 bg-amber-50 border-b border-amber-200 flex items-center justify-between">
            <div className="text-sm font-bold text-amber-950">
              🔍 邮件诊断结果：{debugReport.accountName}（扫描目录：{debugReport.mailboxUsed} · 共找到 {debugReport.totalRoverEmailsFound} 封 Rover 邮件，其中订单候选 {debugReport.priorityBookingEmailsFound} 封）
            </div>
            <button
              onClick={() => setDebugReport(null)}
              className="text-xs font-semibold text-amber-800 hover:underline"
            >
              关闭
            </button>
          </div>
          <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
            {debugReport.inspected?.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                在 {debugReport.mailboxUsed} 中没有找到发件人含 rover.com 或标题含 Rover 的邮件。请确认该邮箱是否确实收到了 Rover 邮件。
              </div>
            ) : (
              debugReport.inspected.map((item, idx) => (
                <div key={idx} className="p-4 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{item.subject || '(无标题)'}</span>
                    <span className="text-[11px] text-slate-400">{item.date} · {item.from}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className={`px-2 py-0.5 rounded font-semibold ${item.matchedFilter ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                      {item.matchedFilter ? '通过订单筛选' : '被判定为非订单邮件'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      狗名：{item.parsedDog}
                    </span>
                    <span className={`px-2 py-0.5 rounded font-semibold ${item.parsedStart ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'}`}>
                      日期：{item.parsedStart ? `${item.parsedStart} → ${item.parsedEnd}` : '未识别到日期'}
                    </span>
                  </div>
                  <pre className="p-2.5 rounded-lg bg-slate-50 text-[11px] text-slate-600 whitespace-pre-wrap font-mono max-h-24 overflow-y-auto">
                    {item.snippet}
                  </pre>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Interactive Rover Email Parser Tester */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">Rover 邮件解析测试台 & 手动粘贴导入</h2>
          </div>
          <button
            onClick={() => {
              setEmailSubject(SAMPLE_ROVER_EMAIL.subject);
              setEmailBody(SAMPLE_ROVER_EMAIL.text);
              setParsedResult(null);
            }}
            className="px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-semibold hover:bg-indigo-100"
          >
            填入示例 Rover 确认邮件
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <label className="text-xs font-medium text-slate-600 shrink-0">导入目标账号：</label>
              <select
                value={testAccountId}
                onChange={(e) => setTestAccountId(Number(e.target.value))}
                className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-sm bg-white"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
            <input
              value={emailSubject}
              onChange={(e) => setEmailSubject(e.target.value)}
              placeholder="邮件标题（Subject），例如：Your Rover Boarding booking for Rocky is confirmed!"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <textarea
              rows={8}
              value={emailBody}
              onChange={(e) => setEmailBody(e.target.value)}
              placeholder="把真实的 Rover 订单确认邮件正文粘贴到这里，点击右侧预览或直接导入..."
              className="w-full rounded-xl border border-slate-200 p-3 text-xs font-mono"
            />
            <div className="flex items-center gap-2">
              <button
                onClick={() => handlePreviewParse(false)}
                disabled={parsing}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
              >
                仅解析预览
              </button>
              <button
                onClick={() => handlePreviewParse(true)}
                disabled={parsing}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
              >
                <Send className="w-3.5 h-3.5" /> 解析并写入看板（自动建提醒）
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 flex flex-col">
            <div className="text-xs font-semibold text-slate-700 mb-2 flex items-center justify-between">
              <span>结构化解析结果</span>
              {parsedResult && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[11px]">
                  识别完整度 {parsedResult.parse_confidence}%
                </span>
              )}
            </div>
            {!parsedResult ? (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400 text-center p-6">
                在左侧粘贴一封 Rover 邮件（或点击「填入示例 Rover 确认邮件」），即可实时验证解析效果。
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-white p-2.5 rounded-lg border border-slate-200/70">
                    <div className="text-[10px] text-slate-400">狗狗 / 品种</div>
                    <div className="font-bold text-slate-900 mt-0.5">{parsedResult.dog_name} {parsedResult.dog_breed ? `(${parsedResult.dog_breed})` : ''}</div>
                  </div>
                  <div className="bg-white p-2.5 rounded-lg border border-slate-200/70">
                    <div className="text-[10px] text-slate-400">主人 / 电话</div>
                    <div className="font-semibold text-slate-800 mt-0.5">{parsedResult.owner_name} {parsedResult.owner_phone}</div>
                  </div>
                  <div className="bg-white p-2.5 rounded-lg border border-slate-200/70">
                    <div className="text-[10px] text-slate-400">入住（Drop-off）</div>
                    <div className="font-semibold text-emerald-700 mt-0.5">{parsedResult.start_date || '未识别'} {parsedResult.start_time}</div>
                  </div>
                  <div className="bg-white p-2.5 rounded-lg border border-slate-200/70">
                    <div className="text-[10px] text-slate-400">离店（Pick-up）</div>
                    <div className="font-semibold text-rose-600 mt-0.5">{parsedResult.end_date || '未识别'} {parsedResult.end_time}</div>
                  </div>
                  <div className="bg-white p-2.5 rounded-lg border border-slate-200/70">
                    <div className="text-[10px] text-slate-400">订单编号 / 状态</div>
                    <div className="font-mono text-slate-700 mt-0.5">{parsedResult.external_id} · {parsedResult.status}</div>
                  </div>
                  <div className="bg-white p-2.5 rounded-lg border border-slate-200/70">
                    <div className="text-[10px] text-slate-400">收益 / 服务类型</div>
                    <div className="font-semibold text-slate-800 mt-0.5">${parsedResult.total_price} · {parsedResult.service_type}</div>
                  </div>
                </div>
                {parsedResult.feeding_notes && (
                  <div className="bg-white p-2.5 rounded-lg border border-slate-200/70">
                    <span className="text-slate-400">喂食：</span>{parsedResult.feeding_notes}
                  </div>
                )}
                {parsedResult.medication_notes && (
                  <div className="bg-white p-2.5 rounded-lg border border-slate-200/70">
                    <span className="text-slate-400">用药：</span>{parsedResult.medication_notes}
                  </div>
                )}
                {parsedResult.warnings?.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
                    {parsedResult.warnings.join('；')}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* API Reference & Gmail Apps Script */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-emerald-600" />
            <h2 className="text-base font-semibold text-slate-900">标准对接接口文档 & Gmail 自动转发脚本</h2>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">切换示例账号密钥：</span>
            <select
              value={docAccountKey}
              onChange={(e) => setDocAccountKey(e.target.value)}
              className="rounded-lg border border-slate-200 px-2.5 py-1 bg-white font-medium"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.account_key}>{a.name} ({a.account_key})</option>
              ))}
            </select>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {/* Endpoint 1 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-xs font-mono">POST</span>
                <code>/api/integrations/email-webhook</code>
                <span className="text-xs font-normal text-slate-500">— 邮件转发 Webhook（自动解析并入库）</span>
              </div>
              <button
                onClick={() => copyText(emailWebhookCurl, 'curl1')}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900"
              >
                {copiedKey === 'curl1' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />} 复制 cURL
              </button>
            </div>
            <pre className="p-3.5 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
              {emailWebhookCurl}
            </pre>
          </div>

          {/* Endpoint 2 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-xs font-mono">POST</span>
                <code>/api/integrations/accounts/:accountKey/bookings</code>
                <span className="text-xs font-normal text-slate-500">— 结构化订单推送接口（支持单条或数组批量）</span>
              </div>
              <button
                onClick={() => copyText(jsonPushCurl, 'curl2')}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900"
              >
                {copiedKey === 'curl2' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />} 复制 cURL
              </button>
            </div>
            <pre className="p-3.5 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
              {jsonPushCurl}
            </pre>
          </div>

          {/* Gmail Apps Script */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Plug className="w-4 h-4 text-amber-500" />
                <span>免 App Password 方案：Google Apps Script 自动抓取 Gmail Rover 邮件</span>
              </div>
              <button
                onClick={() => copyText(appsScriptSnippet, 'gas')}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900"
              >
                {copiedKey === 'gas' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />} 复制脚本
              </button>
            </div>
            <pre className="p-3.5 rounded-xl bg-slate-900 text-emerald-200 text-xs font-mono overflow-x-auto leading-relaxed">
              {appsScriptSnippet}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
