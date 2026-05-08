import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { motion, AnimatePresence } from 'motion/react';

interface ChartProps {
  data: any[];
  title: string;
  dataKey: string;
  color: string;
  unit: string;
}

export function TelemetryChart({ data, title, dataKey, color, unit }: ChartProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-white/50 backdrop-blur-md p-6 rounded-2xl border border-slate-200 shadow-sm"
    >
      <div className="flex justify-between items-center mb-6">
        <h3 className="text-sm font-medium text-slate-500 uppercase tracking-wider">{title}</h3>
        <span className="text-2xl font-bold font-mono text-slate-800">
          {data.length > 0 ? data[data.length - 1][dataKey] : '--'}
          <span className="text-sm font-normal text-slate-400 ml-1">{unit}</span>
        </span>
      </div>
      
      <div className="h-48 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
            <XAxis 
              dataKey="timestamp" 
              hide 
            />
            <YAxis 
              hide={true}
              domain={['auto', 'auto']}
            />
            <Tooltip 
              contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
            />
            <Line 
              type="monotone" 
              dataKey={dataKey} 
              stroke={color} 
              strokeWidth={3} 
              dot={false}
              animationDuration={500}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </motion.div>
  );
}
