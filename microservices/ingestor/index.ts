import mqtt from 'mqtt';
import { InfluxDB, Point } from '@influxdata/influxdb-client';
import * as dotenv from 'dotenv';

// 1. Завантаження конфігурації з .env[cite: 2]
dotenv.config();

const {
    MQTT_URL,
    INFLUX_URL,
    INFLUX_TOKEN,
    INFLUX_ORG,
    INFLUX_BUCKET
} = process.env;

// 2. Ініціалізація клієнта InfluxDB[cite: 2, 5]
const influxDB = new InfluxDB({
    url: INFLUX_URL!,
    token: INFLUX_TOKEN!
});

const writeApi = influxDB.getWriteApi(INFLUX_ORG!, INFLUX_BUCKET!);
const mqttClient = mqtt.connect(MQTT_URL!);

// 3. Обробка підключення до MQTT[cite: 1, 5]
mqttClient.on('connect', () => {
    console.log('📡 Ingestor: Connected to MQTT Broker');
    mqttClient.subscribe(['sensor/data', 'device/status'], (err) => {
        if (!err) {
            console.log('✅ Subscribed to topics: sensor/data, device/status');
        }
    });
});

// 4. Основна логіка обробки повідомлень
mqttClient.on('message', (topic, message) => {
    const payload = message.toString();

    if (topic === 'sensor/data') {
        try {
            const data = JSON.parse(payload);

            // Перевірка на LWT (Last Will) або статус офлайн[cite: 1, 5]
            if (data.status === 'offline') {
                console.log('ℹ️ Device status: offline (skipping data write)');
                return;
            }

            // Створюємо нову точку даних у Measurement 'electricity'[cite: 2, 5]
            const point = new Point('electricity')
                .tag('device_id', 'esp32_solar_01');

            // --- СЕКЦІЯ SOLAR (Панелі) ---
            const solarP = data.solar.v * data.solar.i;
            point.floatField('solar_p', solarP);     // Потужність (W)
            point.floatField('solar_v', data.solar.v); // Напруга (V)
            point.floatField('solar_i', data.solar.i); // Струм (A)

            // --- СЕКЦІЯ MPPT CHARGE (Зарядка) ---[cite: 5]
            const chargeP = data.charge.v * data.charge.i;
            point.floatField('charge_p', chargeP);
            point.floatField('charge_v', data.charge.v);
            point.floatField('charge_i', data.charge.i);

            // --- СЕКЦІЯ LOAD/DISCHARGE (Навантаження) ---[cite: 5]
            const dischargeP = data.discharge.v * data.discharge.i;
            point.floatField('discharge_p', dischargeP);
            point.floatField('discharge_v', data.discharge.v);
            point.floatField('discharge_i', data.discharge.i);
            point.floatField('system_v', data.discharge.v); // Основна напруга системи

            // --- СЕКЦІЯ DEVICES (Окремі пристрої) ---[cite: 5]
            if (data.devices) {
                Object.entries(data.devices).forEach(([id, dev]: [string, any]) => {
                    point.floatField(`${id}_w`, dev.v * dev.i);
                    point.floatField(`${id}_v`, dev.v);
                    point.floatField(`${id}_i`, dev.i);
                });
            }

            // Відправка даних у чергу InfluxDB[cite: 2, 5]
            writeApi.writePoint(point);

            // Логування в консоль для контролю[cite: 5]
            console.log(`📥 [${new Date().toLocaleTimeString()}] Saved:`);
            console.log(`   ☀️ Solar: ${data.solar.v}V / ${data.solar.i}A (${solarP.toFixed(1)}W)`);
            console.log(`   🔋 Charge: ${data.charge.v}V / ${data.charge.i}A`);
            console.log(`   ⚡ Load: ${data.discharge.v}V / ${data.discharge.i}A (${dischargeP.toFixed(1)}W)`);

        } catch (error) {
            console.error('❌ Parsing Error:', error instanceof Error ? error.message : error);
            console.error('Payload was:', payload);
        }
    }

    if (topic === 'device/status') {
        console.log(`ℹ️ System Status Topic Update: ${payload}`);
    }
});

// 5. Обробка помилок та завершення роботи[cite: 5]
mqttClient.on('error', (err) => {
    console.error('⚠️ MQTT Error:', err);
});

process.on('SIGINT', () => {
    console.log('Closing Ingestor services...');
    writeApi.close()
        .then(() => {
            console.log('InfluxDB write buffer flushed and connection closed.');
            process.exit(0);
        })
        .catch(err => {
            console.error('Error during InfluxDB shutdown:', err);
            process.exit(1);
        });
});