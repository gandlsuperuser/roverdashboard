import crypto from 'node:crypto';
import db from '../db.js';

export async function sendToChannel(channel, { title, message, metadata = {} }) {
  let config = {};
  try {
    config = typeof channel.config_json === 'string' ? JSON.parse(channel.config_json) : (channel.config_json || {});
  } catch {
    return { ok: false, responseText: 'Invalid channel config JSON' };
  }

  try {
    let url = '';
    const method = 'POST';
    const headers = { 'Content-Type': 'application/json' };
    let body = {};

    switch (channel.type) {
      case 'bark': {
        const baseUrl = (config.url || '').replace(/\/+$/, '');
        if (!baseUrl) return { ok: false, responseText: 'Bark URL / Device Key 未配置' };
        url = baseUrl;
        body = {
          title,
          body: message,
          group: config.group || 'Rover Dashboard',
          sound: config.sound || 'bell',
        };
        break;
      }

      case 'telegram': {
        const botToken = (config.bot_token || '').trim();
        const chatId = (config.chat_id || '').trim();
        if (!botToken || !chatId) return { ok: false, responseText: 'Telegram Bot Token 或 Chat ID 未配置' };
        url = `https://api.telegram.org/bot${botToken}/sendMessage`;
        body = {
          chat_id: chatId,
          text: `*${title}*\n\n${message}`,
          parse_mode: 'Markdown',
        };
        break;
      }

      case 'discord': {
        url = (config.webhook_url || '').trim();
        if (!url) return { ok: false, responseText: 'Discord Webhook URL 未配置' };
        body = {
          username: 'Rover Dashboard',
          embeds: [
            {
              title,
              description: message,
              color: 0x10b981,
              timestamp: new Date().toISOString(),
            },
          ],
        };
        break;
      }

      case 'wecom': {
        url = (config.webhook_url || '').trim();
        if (!url) return { ok: false, responseText: '企业微信 Webhook URL 未配置' };
        body = {
          msgtype: 'markdown',
          markdown: {
            content: `### ${title}\n${message}`,
          },
        };
        break;
      }

      case 'feishu': {
        url = (config.webhook_url || '').trim();
        if (!url) return { ok: false, responseText: '飞书 Webhook URL 未配置' };
        body = {
          msg_type: 'text',
          content: {
            text: `${title}\n\n${message}`,
          },
        };
        if (config.secret) {
          const timestamp = String(Math.floor(Date.now() / 1000));
          const stringToSign = `${timestamp}\n${config.secret}`;
          const sign = crypto.createHmac('sha256', stringToSign).update('').digest('base64');
          body.timestamp = timestamp;
          body.sign = sign;
        }
        break;
      }

      case 'custom_webhook': {
        url = (config.webhook_url || '').trim();
        if (!url) return { ok: false, responseText: 'Custom Webhook URL 未配置' };
        if (config.auth_header) {
          headers.Authorization = config.auth_header;
        }
        body = {
          event: metadata.type || 'rover_reminder',
          title,
          message,
          timestamp: new Date().toISOString(),
          metadata,
        };
        break;
      }

      default:
        return { ok: false, responseText: `Unsupported channel type: ${channel.type}` };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(url, {
      method,
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    const text = await res.text();
    return {
      ok: res.ok,
      statusCode: res.status,
      responseText: text.slice(0, 500) || `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      responseText: err.name === 'AbortError' ? '请求超时 (12s)' : err.message,
    };
  }
}

export async function dispatchToAllEnabledChannels({ reminderId = null, title, message, metadata = {} }) {
  const channels = await db.all('SELECT * FROM notification_channels WHERE enabled = 1');

  if (channels.length === 0) {
    await db.run(
      `INSERT INTO notification_logs (reminder_id, channel_id, channel_name, channel_type, title, message, status, response_text)
       VALUES (?, NULL, '看板内置提醒', 'in_app', ?, ?, 'success', '未配置外部推送渠道，已记录到看板提醒中心')`,
      [reminderId, title, message]
    );
    return { sentCount: 0, inAppOnly: true, results: [] };
  }

  const results = [];
  for (const ch of channels) {
    const res = await sendToChannel(ch, { title, message, metadata });
    await db.run(
      `INSERT INTO notification_logs (reminder_id, channel_id, channel_name, channel_type, title, message, status, response_text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [reminderId, ch.id, ch.name, ch.type, title, message, res.ok ? 'success' : 'failed', res.responseText]
    );
    results.push({ channelId: ch.id, channelName: ch.name, type: ch.type, ...res });
  }

  return {
    sentCount: results.filter((r) => r.ok).length,
    failedCount: results.filter((r) => !r.ok).length,
    inAppOnly: false,
    results,
  };
}
