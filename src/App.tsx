import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Camera, Film, Wand2, Upload, Loader2, Play, Download, Settings, Crown, Video, Zap, ChevronRight, Image as ImageIcon } from 'lucide-react';
import { useAuth } from './hooks/useAuth';
import { useApiKey } from './hooks/useApiKey';
import { aiService } from './services/ai';
import { createProject, subscribeToProjects, updateProject, uploadVideoToStorage, deductCredit } from './services/db';
import { Project, AppMode, UserProfile } from './types';
import { STYLE_PRESETS, ASPECT_RATIOS } from './constants';
import { cn } from './lib/utils';

export default function App() {
  const { user, profile, loading: authLoading, login, logout } = useAuth();
  const { hasKey, selectKey } = useApiKey();
  const [mode, setMode] = useState<AppMode>('studio');
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [motionStrength, setMotionStrength] = useState<number>(5);
  const [seed, setSeed] = useState('');
  const [preset, setPreset] = useState(STYLE_PRESETS[0]);
  const [sourceImage, setSourceImage] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [showPaywall, setShowPaywall] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (user) {
      setProjectsLoading(true);
      return subscribeToProjects(user.uid, (data) => {
        setProjects(data);
        setProjectsLoading(false);
      });
    } else {
      setProjectsLoading(false);
    }
  }, [user]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setSourceImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleGenerateImage = async () => {
    if (!user) return login();
    if (!profile) return;
    if (profile.credits < 0.2) {
      alert("Not enough credits! Please upgrade to Pro.");
      return;
    }
    if (!prompt) return;
    try {
      setGenerating(true);
      const imgData = await aiService.generateImage(prompt);
      if (imgData) {
        setSourceImage(imgData);
        await deductCredit(user.uid, 0.2);
      }
    } catch (e) {
      alert("Failed to generate image: " + (e as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerate = async () => {
    if (!user) return login();
    if (!hasKey) return selectKey();
    if (!profile) return;
    if (profile.credits < 1) {
      alert("Not enough credits to generate video! Please upgrade to Pro.");
      return;
    }
    if (!prompt) return;

    setGenerating(true);
    try {
      // 1. Save pending project
      let fullPrompt = prompt;
      if (mode === 'studio' && seed) fullPrompt += ` [Seed: ${seed}]`;
      if (mode === 'studio' && motionStrength) fullPrompt += ` [Motion Strength: ${motionStrength}/10]`;
      
      const expandedPrompt = await aiService.expandPrompt(fullPrompt, mode, preset);
      
      const projectId = await createProject(user.uid, {
        title: prompt.slice(0, 30) + '...',
        prompt: fullPrompt,
        expandedPrompt,
        mode,
        aspectRatio,
        ...(mode === 'studio' && { motionStrength }),
        ...(mode === 'fasttrack' && { stylePreset: preset }),
        ...(sourceImage && { sourceImage }),
        status: 'generating'
      });

      if (!projectId) throw new Error("Failed to create project");

      setTimeout(() => setSelectedProject(projects.find(p => p.id === projectId) || null), 500);

      // Deduct immediately on start (or deduct after? Before is safer against abuse)
      await deductCredit(user.uid, 1);

      const op = await aiService.generateVideo(
        expandedPrompt,
        sourceImage ? { data: sourceImage, mimeType: 'image/jpeg' } : undefined,
        aspectRatio
      );

      const finalUri = await aiService.pollOperation(op);

      if (finalUri) {
        // Upload to Firebase Storage
        const uploadResult = await uploadVideoToStorage(user.uid, projectId, finalUri);

        await updateProject(user.uid, projectId, {
          status: 'completed',
          sourceUrl: finalUri,
          videoUrl: uploadResult || `/api/proxy-video?url=${encodeURIComponent(finalUri)}`
        });
      } else {
        throw new Error("No video generated");
      }

    } catch (e) {
      console.error(e);
      alert('Generation Failed: ' + (e as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  if (authLoading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-10 h-10 animate-spin text-violet-500" /></div>;

  return (
    <div className="flex h-full w-full bg-[#050505] text-slate-300 font-sans overflow-hidden border border-white/5">
      
      {/* Sidebar / Tools */}
      <aside className="w-80 border-r border-white/10 bg-[#0A0A0A] flex flex-col z-10 shrink-0 space-y-2">
        <div className="p-6 border-b border-white/5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-violet-600 flex items-center justify-center shadow-[0_0_20px_rgba(139,92,246,0.4)]">
            <Film className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="font-display font-bold text-xl tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white to-white/60">CineVibe AI</h1>
            <p className="text-[10px] uppercase font-semibold text-violet-400 tracking-wider">Veo 3.1 Powered</p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-8 no-scrollbar">
          
          {/* Persona Toggle */}
          <div className="flex bg-black rounded-full border border-white/10 p-1">
            <button
              onClick={() => setMode('studio')}
              className={cn(
                "flex-1 py-1.5 text-xs font-semibold rounded-full transition-all flex items-center justify-center gap-2",
                mode === 'studio' ? "bg-violet-600 text-white" : "text-slate-500 hover:text-slate-300"
              )}
            >
              <Settings className="w-3.5 h-3.5" /> Studio
            </button>
            <button
              onClick={() => setMode('fasttrack')}
              className={cn(
                "flex-1 py-1.5 text-xs font-semibold rounded-full transition-all flex items-center justify-center gap-2",
                mode === 'fasttrack' ? "bg-violet-600 text-white" : "text-slate-500 hover:text-slate-300"
              )}
            >
              <Zap className="w-3.5 h-3.5" /> FastTrack
            </button>
          </div>

          <div className="space-y-4">
            <label className="text-xs font-semibold text-slate-400 uppercase tracking-widest">Vision Prompt</label>
            <textarea 
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="A cinematic tracking shot of a neon-lit cyberpunk street..."
              className="w-full glass-input min-h-32 text-sm resize-none"
            />
          </div>

          <div className="space-y-4">
            <label className="text-xs font-semibold text-slate-400 uppercase tracking-widest flex justify-between items-center">
              Source Image
              <span className="text-slate-500 font-normal lowercase tracking-normal">optional</span>
            </label>
            
            <input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={handleImageUpload} />
            {sourceImage ? (
              <div className="relative aspect-video rounded-xl overflow-hidden group border border-white/10">
                <img src={sourceImage} alt="Source" className="w-full h-full object-cover" />
                <button onClick={() => setSourceImage(null)} className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-sm font-medium">Remove Image</button>
              </div>
            ) : (
              <button onClick={() => fileInputRef.current?.click()} className="w-full h-24 border border-dashed border-white/20 rounded-xl flex flex-col items-center justify-center gap-2 hover:border-violet-500/50 hover:bg-violet-500/5 transition-all text-slate-500 hover:text-slate-300">
                <Upload className="w-5 h-5" />
                <span className="text-sm font-medium">Drop or Link Image</span>
              </button>
            )}
            {/* Generate Image Button via Gemini */}
            <button onClick={handleGenerateImage} disabled={generating || !prompt} className="w-full py-2 bg-black border border-white/5 hover:border-white/10 rounded-lg text-[10px] uppercase tracking-widest font-bold text-slate-400 transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
              <ImageIcon className="w-3.5 h-3.5 text-violet-400" /> Auto-Generate
            </button>
          </div>

          <AnimatePresence mode="popLayout">
            {mode === 'studio' ? (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="space-y-6 pt-4 border-t border-white/5">
                <div className="space-y-3">
                  <label className="text-[11px] text-slate-400 uppercase tracking-widest flex justify-between items-center">
                    Aspect Ratio
                    <span className="text-[11px] text-white font-mono">{aspectRatio}</span>
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {ASPECT_RATIOS.map(ar => (
                      <button 
                        key={ar} 
                        onClick={() => {
                           if (ar === '2.39:1' && profile?.tier !== 'Pro') {
                             setShowPaywall(true);
                           } else {
                             setAspectRatio(ar);
                           }
                        }} 
                        className={cn("py-2 rounded text-[10px] font-medium border transition-all relative overflow-hidden", aspectRatio === ar ? "border-white/20 bg-white/5 text-white" : "border-white/5 bg-black text-slate-500 hover:border-white/10")}
                      >
                        {ar === '2.39:1' && profile?.tier !== 'Pro' && <Crown className="w-2.5 h-2.5 absolute top-1 right-1 text-amber-500 opacity-60" />}
                        {ar}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-3">
                  <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-widest flex justify-between items-center">
                    Motion Strength <span className="text-violet-400 font-mono text-[11px]">{motionStrength}</span>
                  </label>
                  <div className="relative pt-1">
                    <input type="range" min="1" max="10" value={motionStrength} onChange={(e) => setMotionStrength(Number(e.target.value))} className="w-full accent-violet-600 h-1 bg-zinc-800 rounded-full appearance-none outline-none" style={{ WebkitAppearance: 'none' }} />
                  </div>
                </div>
                <div className="space-y-3">
                  <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-widest">Director Seed</label>
                  <input type="text" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="Random" className="w-full glass-input py-2 text-[11px] font-mono" />
                </div>
              </motion.div>
            ) : (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="space-y-4 pt-4 border-t border-white/5">
                <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-widest">Style Presets</label>
                <div className="grid grid-cols-2 gap-2">
                  {STYLE_PRESETS.map(p => (
                    <button key={p} onClick={() => setPreset(p)} className={cn("py-3 px-3 rounded-xl text-left text-[11px] font-medium transition-all relative overflow-hidden", preset === p ? "bg-white/10 text-white" : "bg-black border border-white/5 text-slate-500 hover:border-white/10")}>
                      {preset === p && <motion.div layoutId="preset-outline" className="absolute inset-0 border border-violet-500 rounded-xl" />}
                      <span className="relative z-10">{p}</span>
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="p-6 border-t border-white/5">
           {user ? (
             <button
              onClick={handleGenerate}
              disabled={generating || (!prompt && !sourceImage)}
              className="w-full btn-primary flex items-center justify-center gap-2 group disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:shadow-none"
             >
               {generating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Wand2 className="w-5 h-5 group-hover:rotate-12 transition-transform" />}
               {generating ? 'Directing...' : 'Action!'}
             </button>
           ) : (
             <button onClick={login} className="w-full glass-input text-sm font-medium hover:bg-white/10 transition-all flex justify-center py-3">
               Sign in to Create
             </button>
           )}
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col relative bg-gradient-to-br from-[#050505] to-[#0F0F0F] h-full overflow-hidden">
        
        <header className="h-16 border-b border-white/5 px-8 flex items-center justify-between z-10 shrink-0 bg-black/20 backdrop-blur-md">
          <div className="flex items-center space-x-4">
            <span className="text-[10px] font-mono tracking-widest text-violet-400 uppercase">Project ID: {selectedProject?.id?.slice(0, 7) || 'NEW'}</span>
            <h1 className="text-sm font-medium text-white line-clamp-1 max-w-[300px]">{selectedProject?.title || 'Studio Board'}</h1>
          </div>
          <div className="flex items-center space-x-4">
            {profile && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-violet-500/10 border border-violet-500/20">
                <Zap className="w-3.5 h-3.5 text-violet-400 fill-violet-400" />
                <span className="text-xs font-bold text-violet-100">{profile.credits % 1 !== 0 ? profile.credits.toFixed(1) : profile.credits} Credits</span>
              </div>
            )}
            {!hasKey && user && (
              <button onClick={selectKey} className="px-4 py-1.5 rounded-full bg-amber-500/20 text-amber-500 text-[10px] font-bold tracking-widest uppercase flex items-center gap-2 border border-amber-500/20 hover:bg-amber-500/30 transition-colors">
                <Crown className="w-3.5 h-3.5" /> API Key
              </button>
            )}
            {user && (
              <div className="flex items-center gap-3">
                <button onClick={() => setShowPaywall(true)} className="text-[10px] font-bold text-slate-300 hover:text-white uppercase tracking-widest hover:bg-white/10 px-3 py-1.5 rounded-full transition-all">
                  {profile?.tier === 'Pro' ? 'Manage Pro' : 'Go Pro'}
                </button>
                <div className="h-4 w-[1px] bg-white/10" />
                <button onClick={logout} className="text-[10px] text-slate-500 hover:text-red-400 transition-colors tracking-widest uppercase font-bold px-2">Sign Out</button>
                {user.photoURL && (
                  <img src={user.photoURL} alt="Profile" className="w-8 h-8 rounded-full border border-white/20" />
                )}
              </div>
            )}
          </div>
        </header>

        <div className="flex-1 p-8 overflow-y-auto no-scrollbar z-10 flex flex-col space-y-6 max-w-5xl mx-auto w-full">
            
            {selectedProject ? (
              <div className="w-full flex-1 min-h-[400px] flex flex-col space-y-6">
                <div className="w-full aspect-video rounded-2xl bg-zinc-900 border border-white/10 overflow-hidden relative shadow-2xl group flex-shrink-0">
                  {selectedProject.status === 'completed' && selectedProject.videoUrl ? (
                    <>
                      <video src={selectedProject.videoUrl} autoPlay loop controls className="w-full h-full object-cover" />
                      <div className="absolute bottom-6 left-6 text-white bg-black/40 backdrop-blur-xl px-4 py-2 border border-white/10 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity">
                        <p className="text-xs font-light opacity-60">Current Build</p>
                        <p className="text-[10px] font-semibold uppercase tracking-widest font-mono">Complete // 4K Ready</p>
                      </div>
                    </>
                  ) : selectedProject.status === 'failed' ? (
                     <div className="absolute inset-0 flex flex-col items-center justify-center bg-red-900/10 text-red-400 gap-3 z-10">
                        <Video className="w-12 h-12 opacity-50" />
                        <p className="text-sm font-mono uppercase tracking-widest">ERR_RENDER_FAIL</p>
                     </div>
                  ) : (
                     <div className="absolute inset-0 flex items-center justify-center z-10">
                        {selectedProject.sourceImage && (
                          <div className="absolute inset-0 overflow-hidden z-0">
                            <img src={selectedProject.sourceImage} className="w-full h-full object-cover animate-ken-burns opacity-60 grayscale-[30%]" />
                            <div className="absolute inset-0 bg-black/40"></div>
                          </div>
                        )}
                        <div className="relative w-16 h-16 rounded-full bg-white/10 backdrop-blur-md border border-white/20 flex items-center justify-center z-10">
                          <Loader2 className="w-6 h-6 text-violet-400 animate-spin" />
                        </div>
                        <div className="absolute top-6 left-6 flex items-center space-x-2 px-3 py-1 bg-black/40 backdrop-blur-xl rounded-md border border-white/10 z-10">
                           <span className="block w-2 h-2 rounded-full bg-red-500 animate-pulse"></span>
                           <span className="text-[10px] font-mono font-bold tracking-tighter">VEO3.1_NODE // RENDERING</span>
                        </div>
                     </div>
                  )}
                </div>
                
                <div className="bg-[#111111] border border-white/10 rounded-2xl p-6 shadow-xl flex-shrink-0">
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-[10px] font-bold text-violet-400 tracking-[0.2em] uppercase">Gemini 3 // Director Layer</span>
                    <div className="flex space-x-2">
                       <span className="px-2 py-0.5 rounded bg-violet-900/30 text-violet-400 text-[9px] border border-violet-500/30 uppercase tracking-widest">{selectedProject.mode} Context</span>
                       <span className="px-2 py-0.5 rounded bg-emerald-900/30 text-emerald-400 text-[9px] border border-emerald-500/30 uppercase tracking-widest">Veo 3.1 Syntax</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4">
                    <div className="flex-1 bg-black/40 border border-white/10 rounded-xl p-4 min-w-[200px]">
                      <p className="text-sm text-slate-400 italic font-serif leading-relaxed line-clamp-3">"{selectedProject.expandedPrompt}"</p>
                    </div>
                    {selectedProject.status === 'completed' && selectedProject.videoUrl ? (
                      <button 
                        onClick={() => {
                          if (profile?.tier !== 'Pro') {
                            setShowPaywall(true);
                            return;
                          }
                          const url = selectedProject.videoUrl!.startsWith('http') ? selectedProject.videoUrl : selectedProject.sourceUrl;
                          window.open(url, '_blank');
                        }}
                        className="shrink-0 h-16 w-32 bg-white text-black hover:bg-violet-400 rounded-xl font-bold transition-colors flex items-center justify-center shadow-[0_0_15px_rgba(255,255,255,0.1)] text-[10px] tracking-widest uppercase relative overflow-hidden group"
                      >
                         {profile?.tier !== 'Pro' && <Crown className="w-3 h-3 absolute top-1.5 right-1.5 text-amber-500 opacity-80" />}
                         Export 4K
                      </button>
                    ) : (
                      <div className="shrink-0 h-16 w-32 bg-black border border-white/10 rounded-xl text-slate-500 font-bold flex flex-col items-center justify-center text-[10px] tracking-widest uppercase">
                        <Loader2 className="w-4 h-4 mb-1 animate-spin text-slate-600" /> Wait
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
               <div className="text-center space-y-6 m-auto">
                 <div className="w-20 h-20 bg-[#111111] border border-white/10 rounded-2xl mx-auto flex items-center justify-center shadow-xl">
                    <Film className="w-8 h-8 text-slate-600" />
                 </div>
                 <div>
                  <h2 className="text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-br from-white to-slate-500 pb-2">Neo-Tokyo Nightfall</h2>
                  <p className="text-slate-400 text-sm">Define your vision in the Studio or FastTrack panel to roll camera.</p>
                 </div>
               </div>
            )}

        </div>

        {/* Gallery Strip */}
        <footer className="h-32 border-t border-white/5 bg-black/60 px-8 py-4 flex items-center space-x-6 z-10 shrink-0">
           <div className="flex flex-col w-20 shrink-0">
             <span className="text-[10px] font-bold opacity-40 uppercase tracking-widest">Assets</span>
             <span className="text-xl font-bold text-white">{projectsLoading ? '-' : projects.length}</span>
           </div>
           <div className="flex space-x-3 overflow-hidden overflow-x-auto no-scrollbar w-full h-full pb-2">
             {projectsLoading ? (
               [1, 2, 3, 4, 5].map((i) => (
                 <motion.div 
                   key={i} 
                   initial={{ opacity: 0.3 }} 
                   animate={{ opacity: 0.7 }} 
                   transition={{ repeat: Infinity, duration: 1, direction: 'alternate', delay: i * 0.1 }}
                   className="w-32 h-20 shrink-0 rounded-lg bg-white/5 border border-white/5" 
                 />
               ))
             ) : (
               <>
                 {projects.map(p => (
                   <button 
                    key={p.id} 
                    onClick={() => setSelectedProject(p)}
                    className={cn("w-32 h-20 shrink-0 rounded-lg bg-zinc-800 border transition-all relative overflow-hidden group", selectedProject?.id === p.id ? "border-violet-500/50 shadow-[0_0_15px_rgba(139,92,246,0.3)]" : "border-white/10 hover:border-white/20 opacity-80 hover:opacity-100")}
                   >
                     <div className="absolute inset-0 bg-white/5 z-0"></div>
                     {p.status === 'completed' && p.videoUrl ? (
                        <>
                          <video src={p.videoUrl} className="absolute inset-0 w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity z-0" />
                          <div className="absolute bottom-1 right-1 px-1 bg-black/80 rounded text-[8px] text-white z-10 font-mono">4K</div>
                        </>
                     ) : (p.sourceImage ? (
                        <img src={p.sourceImage} className="absolute inset-0 w-full h-full object-cover opacity-60 z-0" />
                     ) : null)}
                     
                     {p.status === 'generating' && (
                        <>
                          <div className="absolute inset-0 bg-violet-600/10 flex items-center justify-center z-0">
                             <div className="w-16 h-1 bg-zinc-900 rounded-full overflow-hidden">
                               <motion.div initial={{ x: '-100%' }} animate={{ x: '100%' }} transition={{ repeat: Infinity, duration: 1.5, ease: 'linear' }} className="w-full h-full bg-violet-500" />
                             </div>
                          </div>
                          <div className="absolute bottom-1 left-1 text-[8px] text-violet-400 font-mono tracking-widest uppercase">Rndr</div>
                        </>
                     )}
                   </button>
                 ))}
                 {!user && <div className="w-32 h-20 shrink-0 border border-dashed border-white/10 rounded-lg flex items-center justify-center text-[10px] text-slate-600 font-bold uppercase tracking-widest bg-zinc-900/50">Sign in</div>}
               </>
             )}
           </div>
        </footer>

      </main>

      {/* Paywall Modal */}
      <AnimatePresence>
        {showPaywall && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              className="relative w-full max-w-lg bg-[#0A0A0A] border border-white/10 rounded-3xl p-8 overflow-hidden shadow-2xl"
            >
              <div className="absolute top-0 right-0 p-4">
                <button onClick={() => setShowPaywall(false)} className="text-slate-500 hover:text-white transition-colors">
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>
              <div className="text-center space-y-6">
                <div className="w-16 h-16 bg-violet-600 rounded-2xl mx-auto flex items-center justify-center shadow-[0_0_30px_rgba(139,92,246,0.3)]">
                  <Crown className="w-8 h-8 text-white" />
                </div>
                <div>
                  <h2 className="text-2xl font-bold text-white mb-2">Upgrade to CineVibe Pro</h2>
                  <p className="text-slate-400 text-sm">Unlock the full power of Veo 3.1 and Director Mode.</p>
                </div>
                <div className="space-y-3 text-left">
                  {['500 Monthly Generate Credits', '4K Quality Export', 'Priority Rendering Queue', 'Custom Director Prompts'].map((feat, i) => (
                    <div key={i} className="flex items-center gap-3 bg-white/5 p-3 rounded-xl border border-white/5">
                      <Zap className="w-4 h-4 text-violet-400" />
                      <span className="text-sm font-medium text-slate-200">{feat}</span>
                    </div>
                  ))}
                </div>
                <button 
                  onClick={async () => {
                    // Start Stripe Session
                    const res = await fetch('/api/create-checkout-session', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ userId: user?.uid })
                    });
                    const { url } = await res.json();
                    if (url) window.location.href = url;
                  }}
                  className="w-full btn-primary py-4 font-bold text-lg"
                >
                  Get Pro for $29/mo
                </button>
                <div className="pt-4 border-t border-white/10">
                  <button 
                    onClick={async () => {
                       if (!user) return;
                       alert('Simulating AdMob Rewarded Video... (Please wait 3 seconds)');
                       setTimeout(async () => {
                         await deductCredit(user.uid, -1); // Grants +1 credit
                         alert('Ad completed. +1 Credit granted!');
                       }, 3000);
                    }}
                    className="w-full bg-white/5 hover:bg-white/10 text-slate-300 transition-colors py-3 rounded-xl text-xs font-bold uppercase tracking-widest flex justify-center items-center gap-2"
                  >
                    <Play className="w-4 h-4 text-violet-400" /> Watch Ad to Earn 1 Credit
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

