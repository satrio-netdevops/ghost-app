import { useState, useEffect, useCallback } from 'react';
import { 
  Thermometer, 
  Droplets, 
  Wind, 
  Lightbulb, 
  ShieldCheck, 
  Wifi, 
  WifiOff, 
  Power,
  RefreshCcw,
  LayoutDashboard,
  Settings,
  History,
  LogOut,
  Plus
} from 'lucide-react';
import { TelemetryChart } from './components/dashboard/TelemetryChart';
import { useMqtt } from './hooks/useMqtt';
import { useAuth } from './context/AuthContext';

// --- Types ---
interface TelemetryPoint {
  temp: number;
  humidity: number;
  soil_moisture: number;
  light: number;
  timestamp: string;
}

interface ActuatorState {
  id: string;
  name: string;
  type: 'water' | 'light' | 'fan';
  state: 'ON' | 'OFF';
  isPending: boolean;
}

export default function AppContent() {
  const { user, token, logout } = useAuth();
  const [telemetry, setTelemetry] = useState<TelemetryPoint[]>([]);
  const [actuators, setActuators] = useState<ActuatorState[]>([
    { id: '1', name: 'Water Pump #1', type: 'water', state: 'OFF', isPending: false },
    { id: '2', name: 'Overhead Lights', type: 'light', state: 'OFF', isPending: false },
    { id: '3', name: 'Exhaust Fan', type: 'fan', state: 'OFF', isPending: false }
  ]);

  const { lastMessage, isConnected } = useMqtt('', ['ghost/GHOST-01-AF/telemetry', 'ghost/+/status/+']);

  // --- 1. Historical Data Ingestion ---
  useEffect(() => {
    const fetchHistory = async () => {
      try {
        const res = await fetch('/api/analytics/telemetry/GHOST-01-AF?range=1h', {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          // Format timestamps for display
          const formatted = data.map((p: any) => ({
            ...p,
            timestamp: new Date(p.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }));
          setTelemetry(formatted);
        }
      } catch (err) {
        console.error('Failed to pre-populate charts:', err);
      }
    };
    fetchHistory();
  }, [token]);

  // --- 2. Real-time MQTT Handover ---
  useEffect(() => {
    if (lastMessage) {
      setTelemetry(prev => {
        const newPoint = {
          temp: lastMessage.temp,
          humidity: lastMessage.humidity,
          soil_moisture: lastMessage.soil_moisture,
          light: lastMessage.light,
          timestamp: lastMessage.timestamp
        };
        // Keep last 30 points for smooth scrolling
        return [...prev.slice(-29), newPoint];
      });
    }
  }, [lastMessage]);

  // --- 3. Secured Control via API ---
  const handleActuatorToggle = useCallback(async (id: string) => {
    const actuator = actuators.find(a => a.id === id);
    if (!actuator) return;

    setActuators(prev => prev.map(a => a.id === id ? { ...a, isPending: true } : a));

    try {
      const res = await fetch('/api/control/actuator', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          node_id: 'GHOST-01-AF',
          actuator_id: id,
          command: actuator.state === 'ON' ? 'OFF' : 'ON'
        })
      });

      if (!res.ok) throw new Error('API Rejection');
      
      // Simulate confirmation (Real system would wait for MQTT 'status' topic)
      // For this build, the API success acts as intent acknowledgement
      setTimeout(() => {
        setActuators(prev => prev.map(a => {
           if (a.id === id) {
             return { ...a, state: a.state === 'ON' ? 'OFF' : 'ON', isPending: false };
           }
           return a;
        }));
      }, 800);

    } catch (err) {
      console.error('Remote command failed:', err);
      setActuators(prev => prev.map(a => a.id === id ? { ...a, isPending: false } : a));
    }
  }, [actuators, token]);

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar */}
      <aside className="hidden lg:flex w-64 bg-slate-900 flex-col p-6 text-white shrink-0">
        <div className="flex items-center gap-3 mb-10 px-2">
          <div className="w-8 h-8 bg-brand-primary rounded-lg flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-white" />
          </div>
          <span className="font-bold text-xl tracking-tight">GHOST</span>
        </div>
        
        <nav className="flex-1 space-y-2">
          <NavItem icon={<LayoutDashboard size={20} />} label="Dashboard" active />
          <NavItem icon={<History size={20} />} label="History" />
          <NavItem icon={<Settings size={20} />} label="Settings" />
        </nav>

        <div className="mt-auto pt-6 border-t border-slate-800">
          <div className="flex items-center justify-between px-2 mb-4">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-brand-primary/20 border border-brand-primary/30 flex items-center justify-center text-[10px] font-bold">
                {user?.role[0]}
              </div>
              <div className="flex flex-col">
                <span className="text-xs font-bold truncate max-w-[100px]">{user?.email}</span>
                <span className="text-[10px] text-slate-500 uppercase tracking-tighter">{user?.role}</span>
              </div>
            </div>
            <button onClick={logout} className="text-slate-500 hover:text-white transition-colors">
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-6 lg:p-10 max-w-7xl mx-auto w-full">
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <h1 className="text-3xl font-black text-slate-900 tracking-tight">GH-ALPHA-01</h1>
              <span className="bg-emerald-100 text-emerald-700 text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-widest">Active</span>
            </div>
            <p className="text-slate-500 text-sm">Industrial Smart Greenhouse Control System</p>
          </div>
          
          <div className="flex items-center gap-4">
            {/* RBAC protected element */}
            {user?.role === 'ADMIN' && (
              <button className="flex items-center gap-2 bg-white border border-slate-200 px-4 py-2 rounded-xl text-sm font-bold text-slate-600 shadow-sm hover:bg-slate-50 transition-all active:scale-95">
                <Plus size={18} /> Provision Node
              </button>
            )}

            <div className="flex items-center gap-3 px-4 py-2 bg-white rounded-xl border border-slate-200 shadow-sm">
              {isConnected ? (
                <Wifi className="w-4 h-4 text-emerald-500" />
              ) : (
                <WifiOff className="w-4 h-4 text-red-500 animate-pulse" />
              )}
              <span className="text-xs font-bold text-slate-600 uppercase tracking-widest">
                {isConnected ? 'Syncing' : 'Disconnected'}
              </span>
            </div>
          </div>
        </header>

        {/* Real-time Telemetry */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-12">
          <TelemetryChart title="Ambient Temp" data={telemetry} dataKey="temp" color="#ef4444" unit="°C" />
          <TelemetryChart title="Relative Humid" data={telemetry} dataKey="humidity" color="#0ea5e9" unit="%" />
          <TelemetryChart title="Soil Moisture" data={telemetry} dataKey="soil_moisture" color="#10b981" unit="%" />
          <TelemetryChart title="Photon Flux" data={telemetry} dataKey="light" color="#f59e0b" unit="LX" />
        </div>

        {/* Actuators */}
        <div>
          <div className="flex justify-between items-end mb-8">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Physical Actuators</h2>
              <p className="text-xs text-slate-400 mt-1 uppercase font-mono tracking-tighter">Secured via Backend Proxy</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {actuators.map(a => (
              <ActuatorCard key={a.id} actuator={a} onClick={() => handleActuatorToggle(a.id)} />
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}

function NavItem({ icon, label, active = false }: { icon: any, label: string, active?: boolean }) {
  return (
    <a href="#" className={`flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${
      active 
        ? 'bg-brand-primary text-white shadow-xl shadow-emerald-500/20' 
        : 'text-slate-500 hover:text-white hover:bg-slate-800'
    }`}>
      {icon}
      <span className="font-bold text-sm">{label}</span>
    </a>
  );
}

function ActuatorCard({ actuator, onClick }: { actuator: ActuatorState, onClick: () => void }) {
  const Icon = actuator.type === 'water' ? Droplets : actuator.type === 'light' ? Lightbulb : Wind;
  const isOn = actuator.state === 'ON';

  return (
    <div className={`p-8 rounded-3xl border transition-all duration-500 group relative overflow-hidden ${
      isOn 
        ? 'bg-white border-emerald-500/20 ring-1 ring-emerald-500/10' 
        : 'bg-white border-slate-100 hover:border-slate-200'
    }`}>
      {isOn && <div className="absolute top-0 right-0 p-2"><div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_8px_#10b981]" /></div>}
      
      <div className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-6 transition-colors ${
        isOn ? 'bg-emerald-50 text-emerald-500' : 'bg-slate-50 text-slate-300'
      }`}>
        <Icon size={28} />
      </div>

      <div className="mb-8">
        <h3 className="text-lg font-bold text-slate-800 mb-1">{actuator.name}</h3>
        <p className="text-[10px] font-mono text-slate-400 uppercase tracking-widest">Type: {actuator.type}</p>
      </div>

      <button
        onClick={onClick}
        disabled={actuator.isPending}
        className={`w-full py-4 rounded-2xl font-black text-xs uppercase tracking-widest transition-all active:scale-[0.97] flex items-center justify-center gap-3 ${
          actuator.isPending
            ? 'bg-slate-50 text-slate-300 cursor-not-allowed'
            : isOn
              ? 'bg-slate-900 text-white hover:bg-black shadow-lg shadow-slate-900/10'
              : 'bg-brand-primary text-white hover:bg-emerald-600 shadow-xl shadow-emerald-500/20'
        }`}
      >
        {actuator.isPending ? (
          <RefreshCcw size={16} className="animate-spin" />
        ) : (
          <>
            <Power size={16} />
            {isOn ? 'Deactivate' : 'Activate'}
          </>
        )}
      </button>
    </div>
  );
}
