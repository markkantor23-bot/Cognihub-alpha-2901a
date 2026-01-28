
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { saveGameRecord } from '../utils/storage';

interface NeuroSprintGameProps {
  onExit: () => void;
}

interface Item {
  id: number;
  bg: string;
  sc: string;
  shape: string;
}

interface Level {
  name: string;
  seconds: number;
  itemIds: number[];
}

interface Tap {
  type: 'bg' | 'sc';
  value: string;
  t: number;
}

interface LogEntry {
  trial: number;
  level: string;
  target: string;
  response: string;
  rt_ms: number;
  gap_ms: string;
  correct: boolean;
  errorType: string;
}

// -- DATA --
const ITEMS: Item[] = [
  {id:1,  bg:"Yellow",  sc:"Blue",   shape:"Circle"},
  {id:2,  bg:"Green",   sc:"Red",    shape:"Square"},
  {id:3,  bg:"Blue",    sc:"Yellow", shape:"Triangle"},
  {id:4,  bg:"Red",     sc:"Green",  shape:"Star"},
  {id:5,  bg:"Purple",  sc:"Orange", shape:"Circle"},
  {id:6,  bg:"Orange",  sc:"Blue",   shape:"Square"},
  {id:7,  bg:"Pink",    sc:"Yellow", shape:"Star"},
  {id:8,  bg:"Blue",    sc:"Red",    shape:"Triangle"},
  {id:9,  bg:"Green",   sc:"Purple", shape:"Circle"},
  {id:10, bg:"Yellow",  sc:"Red",    shape:"Star"},
  {id:11, bg:"Blue",    sc:"Blue",   shape:"Square"},
  {id:12, bg:"Red",     sc:"Red",    shape:"Circle"},
  {id:13, bg:"Green",   sc:"Green",  shape:"Triangle"},
  {id:14, bg:"Yellow",  sc:"Yellow", shape:"Star"},
  {id:15, bg:"Purple",  sc:"Purple", shape:"Square"},
  {id:16, bg:"Orange",  sc:"Orange", shape:"Circle"},
  {id:17, bg:"Pink",    sc:"Pink",   shape:"Triangle"},
  {id:18, bg:"Blue",    sc:"Green",  shape:"Star"},
  {id:19, bg:"Red",     sc:"Yellow", shape:"Circle"},
  {id:20, bg:"Green",   sc:"Blue",   shape:"Square"},
  {id:21, bg:"Blue",    sc:"Red",    shape:"Star"},
  {id:22, bg:"Yellow",  sc:"Green",  shape:"Triangle"},
  {id:23, bg:"Purple",  sc:"Blue",   shape:"Circle"},
  {id:24, bg:"Green",   sc:"Orange", shape:"Square"},
  {id:25, bg:"Red",     sc:"Purple", shape:"Star"},
  {id:26, bg:"Pink",    sc:"Blue",   shape:"Triangle"},
  {id:27, bg:"Orange",  sc:"Yellow", shape:"Circle"},
  {id:28, bg:"Green",   sc:"Red",    shape:"Square"},
  {id:29, bg:"Blue",    sc:"Orange", shape:"Star"},
  {id:30, bg:"Yellow",  sc:"Purple", shape:"Triangle"},
];

const range = (a: number, b: number) => Array.from({length:(b-a+1)},(_,i)=>a+i);

const LEVELS: Level[] = [
  { name:"Level 1", seconds:30, itemIds: range(1,10)  },
  { name:"Level 2", seconds:30, itemIds: range(11,20) },
  { name:"Level 3", seconds:25, itemIds: range(21,30) }
];

const COLOR_HEX: Record<string, string> = {
  Blue:"#2d6cdf", Red:"#e03a3a", Green:"#25a65a", Yellow:"#f2c94c",
  Orange:"#f2994a", Purple:"#9b51e0", Pink:"#ff6fae"
};

const BG_COLORS = ["Blue","Red","Green","Yellow","Orange","Purple","Pink"];
const SHAPE_NAMES = ["Circle", "Square", "Triangle", "Star", "Diamond"];

// Vocabulary for validation (lowercase)
const VOCAB_COLORS = BG_COLORS.map(c => c.toLowerCase());
const VOCAB_SHAPES = SHAPE_NAMES.map(s => s.toLowerCase());
const FULL_VOCAB = [...VOCAB_COLORS, ...VOCAB_SHAPES];

// Speech Recognition Types
interface IWindow extends Window {
  webkitSpeechRecognition: any;
  SpeechRecognition: any;
}

// -- AUDIO FEEDBACK --
const playFeedback = (type: 'correct' | 'wrong') => {
  if (typeof window === 'undefined') return;
  const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioContext) return;
  
  const ctx = new AudioContext();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  
  osc.connect(gain);
  gain.connect(ctx.destination);
  
  const now = ctx.currentTime;
  
  if (type === 'correct') {
    // High pitch 'ding'
    osc.type = 'sine';
    osc.frequency.setValueAtTime(800, now);
    osc.frequency.exponentialRampToValueAtTime(1200, now + 0.1);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.4);
    osc.start(now);
    osc.stop(now + 0.4);
  } else {
    // Low pitch 'buzz'
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.linearRampToValueAtTime(100, now + 0.2);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3);
    osc.start(now);
    osc.stop(now + 0.3);
  }
};

// -- SHAPE COMPONENT --
const ShapeDisplay: React.FC<{ shape: string; fill: string }> = ({ shape, fill }) => {
  if (shape === "Circle") {
    return <circle cx="50" cy="50" r="32" fill={fill} />;
  } else if (shape === "Square") {
    return <rect x="20" y="20" width="60" height="60" rx="10" fill={fill} />;
  } else if (shape === "Triangle") {
    return <path d="M50 18 L84 80 L16 80 Z" fill={fill} />;
  } else if (shape === "Star") {
    return <path d="M50 14 L61 38 L88 41 L68 58 L74 86 L50 72 L26 86 L32 58 L12 41 L39 38 Z" fill={fill} />;
  } else if (shape === "Diamond") {
    return <path d="M50 14 L84 50 L50 86 L16 50 Z" fill={fill} />;
  }
  return <text x="50" y="55" fill="#111" textAnchor="middle" fontSize="14">{shape}</text>;
};

const NeuroSprintGame: React.FC<NeuroSprintGameProps> = ({ onExit }) => {
  const [levelIndex, setLevelIndex] = useState(0);
  const [running, setRunning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [currentItem, setCurrentItem] = useState<Item | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [correctCount, setCorrectCount] = useState(0);
  const [attemptCount, setAttemptCount] = useState(0);
  const [isListening, setIsListening] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [lastTranscript, setLastTranscript] = useState('');
  
  // Refs
  const tapsRef = useRef<Tap[]>([]);
  const trialStartRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recognitionRef = useRef<any>(null);
  const currentItemRef = useRef<Item | null>(null);
  const runningRef = useRef(running);
  
  // To prevent multiple triggers for the same speech result index
  const processedIndicesRef = useRef<Set<number>>(new Set());

  // Sync refs
  useEffect(() => { currentItemRef.current = currentItem; }, [currentItem]);
  useEffect(() => { runningRef.current = running; }, [running]);

  // -- LOGIC --

  const nextTrial = useCallback(() => {
    tapsRef.current = [];
    setLastTranscript(''); 
    const lvl = LEVELS[levelIndex];
    const subset = lvl.itemIds.map(id => ITEMS.find(it => it.id === id)!);
    const item = subset[Math.floor(Math.random() * subset.length)];
    setCurrentItem(item);
    trialStartRef.current = performance.now();
  }, [levelIndex]);

  const recordTrial = useCallback((isCorrect: boolean, errorType: string, spokenText: string = "") => {
    setAttemptCount(prev => prev + 1);
    if (isCorrect) setCorrectCount(prev => prev + 1);

    const taps = tapsRef.current;
    const rt = Math.round((performance.now()) - trialStartRef.current);
    
    // Determine response string
    let responseStr = "";
    if (errorType.startsWith('voice')) {
       responseStr = spokenText || "Voice";
    } else {
       responseStr = `${taps[0]?.value ?? ""} ${taps[1]?.value ?? ""}`.trim();
    }

    const newEntry: LogEntry = {
      trial: log.length + 1, 
      level: LEVELS[levelIndex].name,
      target: currentItem ? `${currentItem.bg} ${currentItem.sc} ${currentItem.shape}` : "Unknown",
      response: responseStr,
      rt_ms: rt,
      gap_ms: "",
      correct: isCorrect,
      errorType: isCorrect ? "" : errorType
    };

    setLog(prev => [newEntry, ...prev]);

    // Check if we should continue
    if (secondsLeft > 0) {
      nextTrial();
    }
  }, [levelIndex, log.length, currentItem, secondsLeft, nextTrial]);

  // -- VOICE SETUP --
  useEffect(() => {
    const { webkitSpeechRecognition, SpeechRecognition } = window as unknown as IWindow;
    const SpeechRecognitionConstructor = SpeechRecognition || webkitSpeechRecognition;

    if (SpeechRecognitionConstructor) {
      setVoiceSupported(true);
      const recognition = new SpeechRecognitionConstructor();
      recognition.continuous = true;
      recognition.interimResults = true; // IMPORTANT for speed
      recognition.lang = 'en-US';

      recognition.onstart = () => setIsListening(true);
      recognition.onend = () => {
        setIsListening(false);
        // Auto-restart if game is running to ensure continuous listening
        if (runningRef.current && recognitionRef.current) {
           try { recognition.start(); } catch (e) { /* ignore */ }
        }
      };

      recognition.onresult = (event: any) => {
         if (!runningRef.current || !currentItemRef.current) return;
         
         // Only process the latest chunk
         const resultIndex = event.resultIndex;
         
         // Prevent double-processing the same result chunk if we already acted on it (e.g. from interim)
         if (processedIndicesRef.current.has(resultIndex)) return;

         const transcript = event.results[resultIndex][0].transcript.toLowerCase();
         setLastTranscript(transcript);

         // Tokenize: Split by non-letters and filter for valid game words
         const tokens = transcript.split(/[^a-z]+/).filter((w: string) => FULL_VOCAB.includes(w));
         
         // We need at least 3 relevant words: Color Color Shape
         if (tokens.length >= 3) {
             // Take the last 3 recognized valid tokens (allows for self-correction: "Blue... no Green Red Square")
             const [c1, c2, s] = tokens.slice(-3);
             
             const item = currentItemRef.current;
             const tBg = item.bg.toLowerCase();
             const tSc = item.sc.toLowerCase();
             const tSh = item.shape.toLowerCase();
             
             const isCorrect = (c1 === tBg && c2 === tSc && s === tSh);
             
             // Mark this result index as processed so we don't trigger again for the same utterance
             processedIndicesRef.current.add(resultIndex);
             
             // Trigger Logic
             playFeedback(isCorrect ? 'correct' : 'wrong');
             
             // We need to access the stable recordTrial function. 
             // Since we are inside a closure created at mount (due to recognition init), 
             // we rely on the logic that `processedIndicesRef` and `currentItemRef` help bridge state.
             // But `recordTrial` is a React callback. 
             // We will dispatch a custom event or use a ref-stored callback to be safe, 
             // OR just assume the component doesn't unmount/remount often.
             // Best pattern here: call a method on the component scope.
             // Since this effect has no deps, `recordTrial` is stale.
             // FIX: We need a ref for recordTrial too.
             recordTrialRef.current(isCorrect, isCorrect ? 'voice' : 'voice error', `${c1} ${c2} ${s}`);
         }
      };

      recognitionRef.current = recognition;
    }
  }, []); // Run once on mount

  // Ref for recordTrial to allow the static voice callback to call the latest version
  const recordTrialRef = useRef(recordTrial);
  useEffect(() => { recordTrialRef.current = recordTrial; }, [recordTrial]);

  const handleTap = (value: string) => {
    if (!running || !currentItem) return;

    // Determine if this is the first tap (Background) or second tap (Second Color)
    const stepIndex = tapsRef.current.length;
    const type = stepIndex === 0 ? 'bg' : 'sc';
    const now = performance.now();

    tapsRef.current.push({ type, value, t: now });

    // Complete? (Wait for 2 clicks)
    if (tapsRef.current.length === 2) {
      const taps = tapsRef.current;
      const ok =
        taps[0].value === currentItem.bg &&
        taps[1].value === currentItem.sc;

      if (ok) {
        playFeedback('correct');
        recordTrial(true, "");
      } else {
        // Classify error
        const bgOk = taps[0].value === currentItem.bg;
        const scOk = taps[1].value === currentItem.sc;
        
        let err = "Content error";
        if(!bgOk && scOk) err = "1st Color error";
        else if(bgOk && !scOk) err = "2nd Color error";
        else err = "Both Colors error";

        playFeedback('wrong');
        recordTrial(false, err);
      }
    }
  };

  const stopGame = useCallback((timeUp = false) => {
    setRunning(false);
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recognitionRef.current) {
       try { recognitionRef.current.stop(); } catch(e) {}
    }
    
    // Save record to app storage if there was activity
    if (attemptCount > 0) {
      saveGameRecord({
        gameType: 'neuro-sprint',
        level: levelIndex + 1,
        score: correctCount,
        accuracy: Math.round((correctCount / attemptCount) * 100)
      });
    }
  }, [attemptCount, correctCount, levelIndex]);

  const startGame = () => {
    setRunning(true);
    setCorrectCount(0);
    setAttemptCount(0);
    setLog([]);
    processedIndicesRef.current.clear(); // Reset voice history
    
    const lvl = LEVELS[levelIndex];
    setSecondsLeft(lvl.seconds);

    nextTrial();

    // Start voice if supported
    if (voiceSupported && recognitionRef.current) {
        try { recognitionRef.current.start(); } catch(e) {}
    }

    timerRef.current = setInterval(() => {
      setSecondsLeft(prev => {
        if (prev <= 1) {
          stopGame(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const downloadCSV = () => {
    if (log.length === 0) return;
    const header = ["trial","level","target","response","rt_ms","correct","errorType"];
    const rows = [header.join(",")];
    const q = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    [...log].reverse().forEach(r => {
      const line = [
        r.trial, q(r.level), q(r.target), q(r.response), r.rt_ms, r.correct, q(r.errorType)
      ].join(",");
      rows.push(line);
    });
    const blob = new Blob([rows.join("\n")], {type: "text/csv;charset=utf-8"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `neuro_sprint_${LEVELS[levelIndex].name.replace(" ", "_")}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (recognitionRef.current) {
        try { recognitionRef.current.abort(); } catch(e) {}
      }
    };
  }, []);

  // -- RENDER --
  
  return (
    <div className="max-w-2xl mx-auto p-2 sm:p-3 animate-in fade-in duration-500">
      <div className="bg-white rounded-2xl p-3 sm:p-4 shadow-xl border border-slate-100">
        <div className="flex justify-between items-start mb-3">
          <div className="flex-1">
            <h1 className="text-lg sm:text-xl font-black text-slate-800 tracking-tight flex items-center gap-2">
              Neuro Sprint
              {voiceSupported && (
                 <span className={`text-[0.6rem] px-2 py-0.5 rounded-full border ${isListening ? 'bg-red-50 text-red-500 border-red-100 animate-pulse' : 'bg-slate-50 text-slate-400 border-slate-100'}`}>
                    <i className={`fas fa-microphone${isListening ? '' : '-slash'} mr-1`}></i>
                    {isListening ? 'Listening' : 'Voice Ready'}
                 </span>
              )}
            </h1>
            <p className="text-slate-500 text-[0.65rem] mt-1 leading-relaxed">
              Tap <span className="font-bold text-slate-700">Background Color</span> then <span className="font-bold text-slate-700">Inner Color</span>.
              <br/>
              <span className="text-blue-600 font-bold">OR Say:</span> "Background Color" + "Inner Color" + "Shape Name" (e.g., <span className="italic">"Green Red Square"</span>)
            </p>
          </div>
          <button 
             onClick={() => { stopGame(); onExit(); }}
             className="text-slate-400 hover:text-slate-600 transition-colors ml-2"
          >
             <i className="fas fa-times text-base"></i>
          </button>
        </div>

        {/* Stats Bar */}
        <div className="grid grid-cols-4 gap-2 mb-4">
           <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
              <div className="text-[0.5rem] font-bold text-slate-400 uppercase tracking-widest">Level</div>
              <div className="text-sm font-black text-slate-700">{LEVELS[levelIndex].name}</div>
           </div>
           <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
              <div className="text-[0.5rem] font-bold text-slate-400 uppercase tracking-widest">Time Left</div>
              <div className={`text-sm font-mono font-black ${secondsLeft < 5 && running ? 'text-red-500 animate-pulse' : 'text-slate-700'}`}>
                {secondsLeft}s
              </div>
           </div>
           <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
              <div className="text-[0.5rem] font-bold text-slate-400 uppercase tracking-widest">Correct</div>
              <div className="text-sm font-mono font-black text-green-600">{correctCount}</div>
           </div>
           <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
              <div className="text-[0.5rem] font-bold text-slate-400 uppercase tracking-widest">Attempts</div>
              <div className="text-sm font-mono font-black text-slate-700">{attemptCount}</div>
           </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap gap-2 mb-4">
           {!running ? (
             <button 
               onClick={startGame}
               className="px-4 py-1.5 bg-slate-900 text-white text-xs font-bold rounded-lg hover:bg-slate-800 transition-colors shadow-lg shadow-slate-200"
             >
               Start Sprint
             </button>
           ) : (
             <button 
               onClick={() => stopGame(false)}
               className="px-4 py-1.5 bg-red-100 text-red-600 text-xs font-bold rounded-lg hover:bg-red-200 transition-colors"
             >
               Stop
             </button>
           )}
           
           <button 
             onClick={() => setLevelIndex(prev => Math.min(prev + 1, LEVELS.length - 1))}
             disabled={running || levelIndex >= LEVELS.length - 1}
             className="px-4 py-1.5 bg-slate-100 text-slate-600 text-xs font-bold rounded-lg hover:bg-slate-200 transition-colors disabled:opacity-50"
           >
             Next Level
           </button>

           <button 
             onClick={downloadCSV}
             disabled={log.length === 0}
             className="px-4 py-1.5 bg-blue-50 text-blue-600 text-xs font-bold rounded-lg hover:bg-blue-100 transition-colors disabled:opacity-50 ml-auto"
           >
             <i className="fas fa-download mr-1"></i> CSV
           </button>
        </div>

        {/* Game Area */}
        <div className="grid grid-cols-1 md:grid-cols-[1fr_0.9fr] gap-3 mb-4">
           {/* Left: Stimulus */}
           <div 
             className="h-[160px] rounded-xl border-4 border-slate-800 bg-black flex flex-col items-start p-4 relative overflow-hidden shadow-inner"
           >
              {/* Trial Number Indicator */}
              <div className="text-white font-mono text-2xl font-bold leading-none mb-1">
                {running ? log.length + 1 : "-"}
              </div>
              
              {/* Divider Line */}
              <div className="w-full h-px bg-white/30 mb-4" />

              {currentItem && running ? (
                <>
                  <div className="flex items-center gap-4 w-full justify-center">
                     {/* 1. First Color Indicator (Square) */}
                     <svg viewBox="0 0 100 100" className="w-14 h-14 drop-shadow-[0_0_10px_rgba(255,255,255,0.2)]">
                        <rect x="10" y="10" width="80" height="80" rx="4" fill={COLOR_HEX[currentItem.bg] || "#333"} stroke="rgba(255,255,255,0.2)" strokeWidth="2" />
                     </svg>

                     {/* 2. Second Color Indicator (Circle) */}
                     <svg viewBox="0 0 100 100" className="w-14 h-14 drop-shadow-[0_0_10px_rgba(255,255,255,0.2)]">
                        <circle cx="50" cy="50" r="40" fill={COLOR_HEX[currentItem.sc] || "#333"} stroke="rgba(255,255,255,0.2)" strokeWidth="2" />
                     </svg>

                     {/* 3. Shape Type Indicator (White - Static) */}
                     <svg viewBox="0 0 100 100" className="w-14 h-14 drop-shadow-[0_0_10px_rgba(255,255,255,0.2)] opacity-80">
                        <ShapeDisplay 
                          shape={currentItem.shape} 
                          fill="#ffffff" 
                        />
                     </svg>
                  </div>
                  {/* Voice Feedback */}
                  {lastTranscript && (
                    <div className="absolute bottom-2 right-2 text-white/50 text-xs italic">
                       Heard: "{lastTranscript}"
                    </div>
                  )}
                </>
              ) : (
                <div className="flex-1 w-full flex items-center justify-center">
                    <span className="text-slate-500 font-bold text-sm">Press Start</span>
                </div>
              )}
           </div>

           {/* Right: Banks (Unified into one set) */}
           <div className={`flex flex-col justify-center ${!running ? 'opacity-50 pointer-events-none grayscale' : ''}`}>
              <div className="grid grid-cols-2 gap-2">
                 {BG_COLORS.map(c => (
                    <button 
                      key={c}
                      onClick={() => handleTap(c)}
                      className="h-10 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-sm text-slate-700 transition-colors active:scale-95 border border-slate-200 shadow-sm"
                    >
                      {c}
                    </button>
                 ))}
              </div>
           </div>
        </div>

        {/* Log Table */}
        <div className="border-t border-slate-100 pt-3">
           <h3 className="text-xs font-bold text-slate-700 mb-2">Session Log</h3>
           <div className="overflow-x-auto max-h-[150px] overflow-y-auto rounded-lg border border-slate-200">
              <table className="w-full text-[0.6rem] text-left">
                 <thead className="bg-slate-50 text-slate-500 font-bold sticky top-0">
                    <tr>
                       <th className="px-2 py-1.5">#</th>
                       <th className="px-2 py-1.5">Target</th>
                       <th className="px-2 py-1.5">Response</th>
                       <th className="px-2 py-1.5">RT (ms)</th>
                       <th className="px-2 py-1.5">Result</th>
                       <th className="px-2 py-1.5">Error</th>
                    </tr>
                 </thead>
                 <tbody className="divide-y divide-slate-100">
                    {log.map((r, i) => (
                       <tr key={i} className="hover:bg-slate-50">
                          <td className="px-2 py-1 font-mono text-slate-400">{r.trial}</td>
                          <td className="px-2 py-1 font-medium">{r.target}</td>
                          <td className="px-2 py-1 text-slate-600">{r.response}</td>
                          <td className="px-2 py-1 font-mono text-slate-500">{r.rt_ms}</td>
                          <td className={`px-2 py-1 font-bold ${r.correct ? 'text-green-600' : 'text-red-500'}`}>
                             {r.correct ? 'Correct' : 'Wrong'}
                          </td>
                          <td className="px-2 py-1 text-slate-400 italic">{r.errorType}</td>
                       </tr>
                    ))}
                    {log.length === 0 && (
                       <tr>
                          <td colSpan={6} className="px-2 py-4 text-center text-slate-400">
                             No data yet. Start the sprint!
                          </td>
                       </tr>
                    )}
                 </tbody>
              </table>
           </div>
        </div>
      </div>
    </div>
  );
};

export default NeuroSprintGame;
