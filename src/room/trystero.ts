import { joinRoom } from '@trystero-p2p/mqtt';

/** 所有端必须一致；6 位房间码直接作为 room name。 */
export const APP_ID = 'feihualing.example.com';

/** 公共 MQTT-over-WebSocket 中继：只承载 SHA-256 哈希 topic 与加密 SDP/ICE。 */
export const DEFAULT_RELAY = {
  urls: [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker-cn.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt',
  ],
  redundancy: 4,
};

/** 允许替换：localStorage.fhl.relay = {"urls":[...],"redundancy":1}（所有端须一致）。 */
export function relayConfig() {
  try {
    const raw = localStorage.getItem('fhl.relay');
    if (raw) {
      const v = JSON.parse(raw);
      if (Array.isArray(v.urls) && v.urls.length) {
        return { urls: v.urls, redundancy: Math.max(1, Math.min(v.redundancy || v.urls.length, v.urls.length)) };
      }
    }
  } catch { /* 回退默认 */ }
  return DEFAULT_RELAY;
}

export function join(code: string) {
  return joinRoom({ appId: APP_ID, relayConfig: relayConfig() }, code);
}
export type Room = ReturnType<typeof join>;
