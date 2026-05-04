import mqtt from 'mqtt';

const BROKER_URL = 'mqtt://mosquitto:1883'; // Для Node.js використовуємо mqtt://localhost:1883
const client = mqtt.connect(BROKER_URL, {
    clientId: 'ESP32_Solar_Simulator',
    clean: true,
    connectTimeout: 4000,
    // Налаштування "Останньої волі" для миттєвого оновлення статусу
    will: {
        topic: 'sensor/data', // Можна використовувати окремий топік, але наш React чекає активності тут
        payload: Buffer.from(JSON.stringify({ status: 'offline' })),
        qos: 1,
        retain: true
    }
});

// Допоміжні змінні для реалістичності
let batteryV = 25.2;

client.on('connect', () => {
    console.log('🚀 Simulator: Connected to MQTT Broker');

    setInterval(() => {
        // 1. Споживання пристроїв (Device 1, 2, 3)
        const dev1 = { v: 230.2, i: Number((0.1 + Math.random() * 0.2).toFixed(3)) };
        const dev2 = { v: 229.8, i: Number((0.05 + Math.random() * 0.1).toFixed(3)) };
        const dev3 = { v: 230.5, i: Number((0.02 + Math.random() * 0.05).toFixed(3)) };

        const totalLoadW = (dev1.v * dev1.i) + (dev2.v * dev2.i) + (dev3.v * dev3.i);

        // 2. Сонячна генерація
        const solarV = Number((150 + Math.random() * 10).toFixed(1));
        const solarI = Number((2.0 + Math.random() * 1.5).toFixed(2));
        const solarW = solarV * solarI;

        // 3. Зарядка (MPPT) - беремо 98% від сонця
        const chargeW = solarW * 0.98;
        const chargeI = Number((chargeW / (batteryV + 0.4)).toFixed(2));

        // 4. Розрядка (Загальне споживання системи)
        const dischargeI = Number(((totalLoadW * 1.05) / batteryV).toFixed(2));

        const payload = {
            solar: { v: solarV, i: solarI },
            charge: { v: Number((batteryV + 0.4).toFixed(1)), i: chargeI },
            discharge: { v: batteryV, i: dischargeI },
            devices: {
                dev1: dev1,
                dev2: dev2,
                dev3: dev3
            }
        };

        client.publish('sensor/data', JSON.stringify(payload), { qos: 0 });
        console.log(`📤 Sent: Solar ${solarW.toFixed(0)}W | Load ${totalLoadW.toFixed(0)}W`);
    }, 2000); // Відправляємо кожні 2 секунди для плавності графіків
});

client.on('error', (err) => {
    console.error('❌ MQTT Error:', err);
});