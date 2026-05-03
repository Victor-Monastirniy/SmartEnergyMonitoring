import React, { useState, useEffect, useRef } from 'react';
import mqtt from 'mqtt';
import {
  Sun, Battery, Zap, Activity, TrendingUp,
  Cpu, Smartphone, Refrigerator, Gauge
} from 'lucide-react';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts';
import VAGraph from "./components/VAGraph.tsx";

// --- Interfaces ---
interface HistoryPoint {
  timestamp: number;
  time: string;
  solar: number;
  consumption: number;
  solar_v: number;
  solar_i: number;
  charge_v: number;
  charge_i: number;
  discharge_v: number;
  discharge_i: number;
}

interface SystemStatus {
  solarPower: number;
  chargePower: number;
  dischargePower: number;
  solarV: number;
  solarA: number;
  dischargeV: number;
  dischargeA: number;
  batteryCharge: number;
  batteryTemp: number;
  mpptEfficiency: number;
}

interface ConsumerDevice {
  id: string;
  name: string;
  consumption: number;
  voltage: number;
  current: number;
  icon: any;
  color: string;
}

let globalMqttClient: mqtt.MqttClient | null = null;

const App = () => {
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [isMqttConnected, setIsMqttConnected] = useState(false);
  const lastDataTime = useRef<number>(Date.now());

  const [status, setStatus] = useState<SystemStatus>({
    solarPower: 0,
    chargePower: 0,
    dischargePower: 0,
    solarV: 0,
    solarA: 0,
    dischargeV: 0,
    dischargeA: 0,
    batteryCharge: 82,
    batteryTemp: 24.5,
    mpptEfficiency: 0,
  });

  const [devices, setDevices] = useState<ConsumerDevice[]>([
    { id: 'dev1', name: 'Device 1', consumption: 0, voltage: 0, current: 0, icon: Cpu, color: 'text-indigo-500' },
    { id: 'dev2', name: 'Device 2', consumption: 0, voltage: 0, current: 0, icon: Refrigerator, color: 'text-amber-500' },
    { id: 'dev3', name: 'Device 3', consumption: 0, voltage: 0, current: 0, icon: Smartphone, color: 'text-emerald-500' },
  ]);

  // Функція для створення однакового формату часу
  const formatTime = (date: Date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  useEffect(() => {
    // 1. ПЕРШИМ ДІЛОМ: Завантажуємо історію, щоб графіки НЕ були порожніми
    fetch('http://localhost:3000/api/history')
        .then(res => res.json())
        .then(data => {
          const historyData = data.map((d: any) => ({
            timestamp: new Date(d.time).getTime(),
            time: formatTime(new Date(d.time)),
            solar: d.solar_p || 0,
            consumption: d.discharge_p || 0,
            solar_v: d.solar_v || 0,
            solar_i: d.solar_i || 0,
            charge_v: d.charge_v || 0,
            charge_i: d.charge_i || 0,
            discharge_v: d.discharge_v || 0,
            discharge_i: d.discharge_i || 0,
          })).sort((a: any, b: any) => a.timestamp - b.timestamp);

          setHistory(historyData);
        })
        .catch(err => console.error("History load failed", err));

    // 2. MQTT ПІДКЛЮЧЕННЯ
    if (!globalMqttClient) {
      globalMqttClient = mqtt.connect('ws://localhost:9001', {
        clientId: 'smart_ui_' + Math.random().toString(16).substring(2, 8),
      });
    }

    const client = globalMqttClient;
    client.on('connect', () => client.subscribe(['sensor/data']));

    const handleMessage = (topic: string, message: Buffer) => {
      try {
        const payload = JSON.parse(message.toString());
        const now = new Date();

        if (topic === 'sensor/data') {
          lastDataTime.current = Date.now();
          setIsMqttConnected(true);

          const pS = payload.solar.v * payload.solar.i;
          const pD = payload.discharge.v * payload.discharge.i;

          // Оновлюємо статус (цифри у віджетах)
          setStatus(prev => ({
            ...prev,
            solarPower: pS,
            solarV: payload.solar.v,
            solarA: payload.solar.i,
            chargePower: payload.charge.v * payload.charge.i,
            dischargePower: pD,
            dischargeV: payload.discharge.v,
            dischargeA: payload.discharge.i,
            mpptEfficiency: pS > 0 ? ((payload.charge.v * payload.charge.i) / pS) * 100 : 0,
          }));

          // 3. ДОДАЄМО В ІСТОРІЮ (Тут магія безперервності)
          setHistory(prev => {
            const newPoint: HistoryPoint = {
              timestamp: now.getTime(),
              time: formatTime(now),
              solar: pS,
              consumption: pD,
              solar_v: payload.solar.v,
              solar_i: payload.solar.i,
              charge_v: payload.charge.v,
              charge_i: payload.charge.i,
              discharge_v: payload.discharge.v,
              discharge_i: payload.discharge.i
            };

            // Беремо стару історію, додаємо точку, сортуємо і тримаємо вікно у 30-50 точок[cite: 6]
            const combined = [...prev, newPoint]
                .sort((a, b) => a.timestamp - b.timestamp) // Сортуємо, щоб MQTT не "врізався" в середину
                .slice(-50); // Збільшив ліміт, щоб бачити довшу історію

            return combined;
          });

          // Оновлення окремих девайсів
          setDevices(prev => prev.map(d => {
            const devData = payload.devices[d.id];
            return devData ? { ...d, voltage: devData.v, current: devData.i, consumption: devData.v * devData.i } : d;
          }));
        }
      } catch (e) { console.error("Data error", e); }
    };

    client.on('message', handleMessage);
    return () => { client.removeListener('message', handleMessage); };
  }, []);

  // --- UI Components ---
  const StatCard = ({ title, value, unit, icon: Icon, color }: any) => (
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 flex flex-col gap-2 transition-all hover:shadow-md">
        <div className={`p-2 w-fit rounded-lg ${color}`}><Icon size={24} className="text-white" /></div>
        <div>
          <p className="text-slate-500 text-sm font-medium">{title}</p>
          <h3 className="text-2xl font-bold text-slate-800">{value.toFixed(1)} <span className="text-sm font-normal text-slate-400">{unit}</span></h3>
        </div>
      </div>
  );

  const ConsumerCard = ({ device }: { device: ConsumerDevice }) => {
    const Icon = device.icon;
    const isOnline = device.consumption > 1;
    return (
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-100 flex items-center justify-between transition-all hover:border-indigo-100">
          <div className="flex items-center gap-4">
            <div className={`p-3 rounded-xl bg-slate-50 ${device.color}`}><Icon size={24} /></div>
            <div><h3 className="font-bold text-slate-800">{device.name}</h3><span className={`text-xs font-medium uppercase ${isOnline ? 'text-emerald-500' : 'text-slate-400'}`}>{isOnline ? 'Active' : 'Standby'}</span></div>
          </div>
          <div className="text-right">
            <p className="text-lg font-bold text-slate-800">{device.consumption.toFixed(0)}W</p>
            <p className="text-[10px] text-slate-400">{device.voltage.toFixed(1)}V / {device.current.toFixed(2)}A</p>
          </div>
        </div>
    );
  };

  return (
      <div className="min-h-screen p-4 md:p-8 max-w-7xl mx-auto space-y-8 w-full bg-slate-50 font-sans">
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 w-full">
          <div><h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">SmartEnergy <span className="text-indigo-600">Pro</span></h1><p className="text-slate-500 text-sm">Real-time system monitoring</p></div>
          <div className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm font-bold ${isMqttConnected ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
            <div className={`w-2.5 h-2.5 rounded-full ${isMqttConnected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`}></div>
            {isMqttConnected ? 'Live Data' : 'Offline (Showing History)'}
          </div>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 w-full">
          <StatCard title="Solar Generation" value={status.solarPower} unit="W" icon={Sun} color="bg-amber-500" />
          <StatCard title="Total Load" value={status.dischargePower} unit="W" icon={Zap} color="bg-rose-500" />
          <StatCard title="Battery Storage" value={status.batteryCharge} unit="%" icon={Battery} color="bg-emerald-500" />
          <StatCard title="MPPT Efficiency" value={status.mpptEfficiency} unit="%" icon={TrendingUp} color="bg-indigo-500" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
            <h2 className="text-lg font-bold text-slate-800 mb-6">Energy Production vs Usage</h2>
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={history}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="time" tick={{fill: '#94a3b8', fontSize: 10}} minTickGap={60} />
                  <YAxis tick={{fill: '#94a3b8', fontSize: 12}} />
                  <Tooltip contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                  <Area isAnimationActive={false} type="monotone" dataKey="solar" stroke="#f59e0b" fillOpacity={0.1} fill="#f59e0b" strokeWidth={3} name="Solar (W)" />
                  <Area isAnimationActive={false} type="monotone" dataKey="consumption" stroke="#f43f5e" fillOpacity={0.1} fill="#f43f5e" strokeWidth={3} name="Load (W)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className="lg:col-span-1 bg-white p-6 rounded-2xl shadow-sm border border-slate-100 flex flex-col items-center justify-center gap-8">
            <Gauge size={80} className="text-indigo-500" />
            <div className="text-center">
              <p className="text-slate-400 font-bold uppercase text-[10px]">System Voltage</p>
              <h2 className="text-5xl font-black text-slate-800">{status.dischargeV.toFixed(1)}V</h2>
              <p className="text-slate-400 font-medium">{status.dischargeA.toFixed(2)}A Load</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <VAGraph title="Solar" icon="☀️" data={history} vKey="solar_v" iKey="solar_i" vColor="#f59e0b" iColor="#10b981" />
          <VAGraph title="MPPT" icon="🔋" data={history} vKey="charge_v" iKey="charge_i" vColor="#3b82f6" iColor="#8b5cf6" />
          <VAGraph title="Load" icon="⚡" data={history} vKey="discharge_v" iKey="discharge_i" vColor="#ef4444" iColor="#6366f1" />
        </div>

        <section className="space-y-4 pb-8">
          <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2"><Activity size={24} className="text-indigo-600" /> Devices</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">{devices.map(device => (<ConsumerCard key={device.id} device={device} />))}</div>
        </section>
      </div>
  );
};

export default App;