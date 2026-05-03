import express from 'express';
import cors from 'cors';
import { InfluxDB } from '@influxdata/influxdb-client';
import * as dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = 3000;

// Налаштування InfluxDB з .env
const { INFLUX_URL, INFLUX_TOKEN, INFLUX_ORG, INFLUX_BUCKET } = process.env;
const queryApi = new InfluxDB({ url: INFLUX_URL!, token: INFLUX_TOKEN! }).getQueryApi(INFLUX_ORG!);

app.use(cors());
app.use(express.json());

// Ендпоінт для отримання історії
app.get('/api/history', async (req, res) => {
    // Запит: отримати дані за останні 1 годину, згрупувати по 1 хвилині[cite: 2]
    const fluxQuery = `
        from(bucket: "${INFLUX_BUCKET}")
        |> range(start: -1h)
        |> filter(fn: (r) => r["_measurement"] == "electricity")
        |> aggregateWindow(every: 1m, fn: mean, createEmpty: false)
        |> yield(name: "mean")
    `;

    try {
        const results: any[] = [];
        queryApi.queryRows(fluxQuery, {
            next(row, tableMeta) {
                const o = tableMeta.toObject(row);
                results.push({
                    time: o._time,
                    field: o._field,
                    value: o._value
                });
            },
            error(error) {
                console.error(error);
                res.status(500).json({ error: 'Query failed' });
            },
            // ... усередині queryApi.queryRows
            complete() {
                // 1. Групуємо результати за сирим часом (o._time), а не за рядком локального часу
                const grouped = results.reduce((acc, curr) => {
                    const rawTime = curr.time; // залишаємо ISO формат
                    if (!acc[rawTime]) acc[rawTime] = { time: rawTime };
                    acc[rawTime][curr.field] = curr.value;
                    return acc;
                }, {});

                // 2. Перетворюємо в масив і СОРТУЄМО хронологічно[cite: 3, 4]
                const formattedData = Object.values(grouped).sort((a, b) =>
                    new Date(a.time).getTime() - new Date(b.time).getTime()
                );

                res.json(formattedData);
            },
        });
    } catch (e) {
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

app.listen(PORT, () => console.log(`🚀 API Gateway history API: http://localhost:${PORT}`));