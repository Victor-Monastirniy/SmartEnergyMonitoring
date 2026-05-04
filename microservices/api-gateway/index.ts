import express from 'express';
import cors from 'cors';
import { InfluxDB } from '@influxdata/influxdb-client';
import * as dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = 3000;

const { INFLUX_URL, INFLUX_TOKEN, INFLUX_ORG, INFLUX_BUCKET } = process.env;
const queryApi = new InfluxDB({
    url: INFLUX_URL!,
    token: INFLUX_TOKEN!
}).getQueryApi(INFLUX_ORG!);

app.use(cors());
app.use(express.json());

app.get('/api/history', async (req, res) => {
    const range = req.query.range || '1h';
    const window = req.query.window || '1m';

    const fluxQuery = `
        from(bucket: "${INFLUX_BUCKET}")
        |> range(start: -${range})
        |> filter(fn: (r) => r["_measurement"] == "electricity")
        |> aggregateWindow(every: ${window}, fn: mean, createEmpty: false)
        |> yield(name: "mean")
    `;

    try {
        const results: any[] = [];
        queryApi.queryRows(fluxQuery, {
            next(row, tableMeta) {
                const o = tableMeta.toObject(row);
                results.push({ time: o._time, field: o._field, value: o._value });
            },
            error(error) {
                console.error("Influx Query Error:", error);
                res.status(500).json({ error: 'Query failed' });
            },
            complete() {
                const grouped = results.reduce((acc, curr) => {
                    const t = curr.time;
                    if (!acc[t]) acc[t] = { time: t };
                    acc[t][curr.field] = curr.value;
                    return acc;
                }, {});

                const formattedData = Object.values(grouped).sort((a: any, b: any) =>
                    new Date(a.time).getTime() - new Date(b.time).getTime()
                );
                res.json(formattedData);
            },
        });
    } catch (e) {
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

app.listen(PORT, () => console.log(`🚀 API Gateway: http://localhost:${PORT}`));