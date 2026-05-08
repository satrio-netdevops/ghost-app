import { useEffect, useState, useCallback } from 'react';
import mqtt from 'mqtt';

export interface TelemetryData {
  node_id: string;
  temp: number;
  humidity: number;
  soil_moisture: number;
  light: number;
  timestamp: string;
}

export function useMqtt(brokerUrl: string, topics: string[]) {
  const [client, setClient] = useState<mqtt.MqttClient | null>(null);
  const [lastMessage, setLastMessage] = useState<TelemetryData | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    // Connect to the local Aedes broker (standard production pattern)
    // In this preview environment, it's proxied through the same port (3000)
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const host = window.location.host; // e.g. localhost:3000 or the cloud URL
    const brokerUrl = `${protocol}://${host}`;

    console.log(`Connecting to real GHOST broker at: ${brokerUrl}`);

    const mqttClient = mqtt.connect(brokerUrl, {
      clean: true,
      connectTimeout: 5000,
      reconnectPeriod: 2000,
    });

    mqttClient.on('connect', () => {
      console.log('Connected to GHOST MQTT Broker');
      setIsConnected(true);
      topics.forEach(topic => mqttClient.subscribe(topic));
    });

    mqttClient.on('message', (topic, message) => {
      try {
        const payload = JSON.parse(message.toString());
        setLastMessage({
          ...payload,
          timestamp: new Date().toLocaleTimeString(),
        });
      } catch (e) {
        console.error('Failed to parse MQTT message', e);
      }
    });

    mqttClient.on('error', (err) => {
      console.error('MQTT Connection Error:', err);
      mqttClient.end();
    });

    setClient(mqttClient);

    return () => {
      mqttClient.end();
    };
  }, [brokerUrl, JSON.stringify(topics)]);

  const publishCommand = useCallback((topic: string, message: object) => {
    if (client && isConnected) {
      client.publish(topic, JSON.stringify(message));
    }
  }, [client, isConnected]);

  return { lastMessage, isConnected, publishCommand };
}
