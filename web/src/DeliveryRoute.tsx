import { useEffect, useRef, useState } from "react";
import { Bike, Check, ChefHat, House, Store } from "lucide-react";
import { stages } from "../../src/order-types";

// This is an illustration of the accelerated demo clock, never a GPS location.
// Only a server-confirmed delivery can move the marker to the doorstep.
export function DeliveryRoute({ step, placedAt }: { step: number; placedAt: number }) {
  const road = useRef<SVGPathElement>(null);
  const [position, setPosition] = useState({ x: 43, y: 91, fraction: 0 });
  useEffect(() => {
    const route = road.current;
    if (!route) return;
    const departure = stages[3].seconds;
    const duration = stages[4].seconds - departure;
    const update = () => {
      const elapsed = (Date.now() - placedAt) / 1000 - departure;
      const fraction = step === 4 ? 1 : step === 3 ? Math.max(.04, Math.min(.96, elapsed / duration)) : 0;
      const { x, y } = route.getPointAtLength(route.getTotalLength() * fraction);
      setPosition({ x, y, fraction });
    };
    update();
    if (step !== 3) return;
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [step, placedAt]);
  const Icon = step === 4 ? Check : step === 3 ? Bike : step === 2 ? ChefHat : Store;
  const path = "M43 91H105Q113 91 113 83V60Q113 52 121 52H175Q183 52 183 60V73Q183 81 191 81H259Q267 81 267 73V44Q267 36 275 36H336";
  return <div className="route-map">
    <svg viewBox="0 0 380 135" aria-hidden="true">
      <path fill="#f1ede6" d="M0 0H380V135H0Z" />
      <path fill="#d6e7cd" d="M0 0H69V48H0ZM127 99H208V135H127ZM311 61H380V135H311Z" />
      <path fill="none" stroke="#bde2ec" strokeWidth="17" d="M218 -20Q244 29 222 65T243 155" />
      <g fill="none" stroke="#fff" strokeWidth="5">
        <path d="M-10 53H184M-10 90H113M267 36H398M0 114H120M185 82H400M113 -10V142M71 -10V135M181 -10V137M268 -10V145M307 -12V140M338 -12V95M25 2V138M144 0V54M113 19H218M221 106H394" />
        <path strokeWidth="9" d="M291 -20L254 44L-10 109M47 -10L159 145M316 146L397 50"/>
      </g>
      <path d={path} stroke="white" strokeWidth="10" fill="none" />
      <path d={path} stroke="#d78d69" strokeWidth="3" strokeDasharray="3 6" strokeLinecap="round" fill="none" />
      <path ref={road} d={path} pathLength="1" stroke="#f35619" strokeWidth="5" strokeLinecap="round"
        strokeDasharray={`${position.fraction} 1`} fill="none" />
      {step > 2 && <g transform="translate(33 81)"><Store size={20} /></g>}
      {step < 4 && <g transform="translate(325 25)"><House size={22} /></g>}
      <g transform={`translate(${position.x} ${position.y})`}>
        <circle r="19" stroke="white" strokeWidth="3" fill={step === 4 ? "#117744" : "#ee4a10"} />
        <Icon x={-10} y={-10} size={20} color="#fff" />
      </g>
    </svg>
    <span>Simulated route</span>
  </div>;
}
