const socket=io();
const $=id=>document.getElementById(id);
let role=null,code=null,hostKey=null,playerId=null,playerCards=[],drawn=[],markedNumbers=[],lastNumber=null;
let classicMode=false,classicTimer=null,classicFinished=false;
const sections=["home","host","join","player"];

/* Musica suspense del riepilogo: avvio e arresto esclusivamente manuali. */
let summaryUtterance=null,summaryActive=false,summaryTimer=null;
const summaryButton=$("summaryBtn");
const suspenseButton=$("suspenseBtn");
const suspenseAudio=new Audio("/sounds/suspense%20(mp3cut.net).m4a");
suspenseAudio.preload="auto";
suspenseAudio.loop=true;
suspenseAudio.volume=0.22;
suspenseAudio.load();
function resetSummarySpeech(message){
 summaryActive=false;
 summaryUtterance=null;
 if(summaryTimer!==null){clearTimeout(summaryTimer);summaryTimer=null;}
 if(summaryButton){
  summaryButton.textContent="🔊 RIEPILOGO NUMERI";
  summaryButton.classList.remove("is-speaking");
 }
 if(message)$("hostMessage").textContent=message;
}
function stopSuspenseMusic(){
 suspenseAudio.pause();
 try{suspenseAudio.currentTime=0;}catch(e){}
 if(suspenseButton){
  suspenseButton.textContent="🎵 AVVIA MUSICA SUSPENSE";
  suspenseButton.classList.remove("is-speaking");
  suspenseButton.setAttribute("aria-pressed","false");
 }
}
if(suspenseButton){
 suspenseButton.addEventListener("click",()=>{
  if(!suspenseAudio.paused){
   stopSuspenseMusic();
   $("hostMessage").textContent="Musica suspense interrotta.";
   return;
  }
  suspenseAudio.currentTime=0;
  suspenseAudio.play().then(()=>{
   suspenseButton.textContent="■ STOP MUSICA SUSPENSE";
   suspenseButton.classList.add("is-speaking");
   suspenseButton.setAttribute("aria-pressed","true");
   $("hostMessage").textContent="Musica suspense in riproduzione. Fermala quando hai terminato il riepilogo.";
  }).catch(error=>{
   stopSuspenseMusic();
   $("hostMessage").textContent="Non riesco ad avviare la musica ("+(error.name||"errore")+"). Premi di nuovo il pulsante.";
  });
 });
}
suspenseAudio.addEventListener("error",()=>{
 if(suspenseButton)$("hostMessage").textContent="File della musica suspense non disponibile.";
});
function speakSummaryNumbers(numbers,index,italianVoice){
 if(!summaryActive)return;
 if(index>=numbers.length){
  resetSummarySpeech("Riepilogo completato. Se la musica è ancora in corso, puoi fermarla con il pulsante STOP.");
  return;
 }
 const utterance=new SpeechSynthesisUtterance(String(numbers[index]));
 utterance.lang="it-IT";
 utterance.rate=0.86;
 utterance.pitch=1;
 if(italianVoice)utterance.voice=italianVoice;
 utterance.onend=()=>{
  if(summaryActive){
   summaryTimer=setTimeout(()=>{
    summaryTimer=null;
    speakSummaryNumbers(numbers,index+1,italianVoice);
   },850);
  }
 };
 utterance.onerror=event=>{
  if(summaryActive)resetSummarySpeech("La voce si è interrotta ("+(event.error||"errore")+"). La musica suspense, se attiva, continua fino allo STOP manuale.");
 };
 summaryUtterance=utterance;
 window.speechSynthesis.speak(utterance);
}
if(summaryButton){
 summaryButton.addEventListener("click",()=>{
  if(summaryActive){
   if("speechSynthesis" in window)window.speechSynthesis.cancel();
   resetSummarySpeech("Riepilogo interrotto.");
   return;
  }
  if(!drawn.length){
   $("hostMessage").textContent="Non è ancora uscito nessun numero da riepilogare.";
   return;
  }
  if(!("speechSynthesis" in window)||!("SpeechSynthesisUtterance" in window)){
   $("hostMessage").textContent="La sintesi vocale non è supportata da questo browser. Puoi comunque usare la musica suspense con il pulsante dedicato.";
   return;
  }
  summaryActive=true;
  summaryButton.textContent="■ INTERROMPI RIEPILOGO";
  summaryButton.classList.add("is-speaking");
  const sortedNumbers=[...drawn].sort((a,b)=>a-b);
  const italianVoice=window.speechSynthesis.getVoices().find(voice=>voice.lang&&voice.lang.toLowerCase().startsWith("it"));
  $("hostMessage").textContent="Riepilogo vocale in corso: introduzione e poi numeri con pausa tra un’estrazione e l’altra.";
  const introduction=new SpeechSynthesisUtterance("Ecco un riepilogo dei numeri estratti.");
  introduction.lang="it-IT";
  introduction.rate=0.9;
  introduction.pitch=1;
  if(italianVoice)introduction.voice=italianVoice;
  introduction.onend=()=>{
   if(summaryActive){
    summaryTimer=setTimeout(()=>{
     summaryTimer=null;
     speakSummaryNumbers(sortedNumbers,0,italianVoice);
    },650);
   }
  };
  introduction.onerror=event=>{
   if(summaryActive)resetSummarySpeech("La voce si è interrotta ("+(event.error||"errore")+").");
  };
  summaryUtterance=introduction;
  window.speechSynthesis.speak(introduction);
 });
}
function show(id){sections.forEach(s=>$(s).classList.toggle("hidden",s!==id));}

/* Effetto suspense: rullo leggero di palline generato dal browser, senza file esterni. */
let drawAudioContext=null, drawNoiseSource=null, drawNoiseGain=null, drawAudioNodes=[];
async function startDrawRoll(){
 try{
  const AudioCtx=window.AudioContext||window.webkitAudioContext;
  if(!AudioCtx)return;
  if(!drawAudioContext)drawAudioContext=new AudioCtx();
  await drawAudioContext.resume();
  stopDrawRoll();
  const ctx=drawAudioContext, length=ctx.sampleRate*2, buffer=ctx.createBuffer(1,length,ctx.sampleRate);
  const data=buffer.getChannelData(0);
  for(let i=0;i<length;i++)data[i]=(Math.random()*2-1)*0.7;
  const source=ctx.createBufferSource();source.buffer=buffer;source.loop=true;
  const filter=ctx.createBiquadFilter();filter.type="bandpass";filter.frequency.value=780;filter.Q.value=0.7;
  const gain=ctx.createGain();gain.gain.value=0.0001;
  const tremolo=ctx.createOscillator(), tremoloGain=ctx.createGain();
  tremolo.frequency.value=13;tremoloGain.gain.value=0.055;
  tremolo.connect(tremoloGain);tremoloGain.connect(gain.gain);
  source.connect(filter);filter.connect(gain);gain.connect(ctx.destination);
  source.start();tremolo.start();
  gain.gain.setTargetAtTime(0.13,ctx.currentTime,0.12);
  drawNoiseSource=source;drawNoiseGain=gain;drawAudioNodes=[filter,tremolo,tremoloGain];
 }catch(e){/* Audio facoltativo: l'estrazione deve funzionare anche se l'audio è bloccato. */}
}
function stopDrawRoll(){
 if(!drawAudioContext||!drawNoiseSource)return;
 const ctx=drawAudioContext,source=drawNoiseSource,gain=drawNoiseGain;
 try{gain.gain.setTargetAtTime(0.0001,ctx.currentTime,0.035);source.stop(ctx.currentTime+0.18);}catch(e){}
 drawNoiseSource=null;drawNoiseGain=null;drawAudioNodes=[];
}

function request(event,data){
 return new Promise(resolve=>{
  if(!socket.connected){resolve({ok:false,error:"Connessione assente. Attendi il ripristino della rete."});return;}
  socket.timeout(9000).emit(event,data,(err,result)=>{
   if(err)resolve({ok:false,error:"Il server non risponde. Riprova tra qualche secondo."});
   else resolve(result||{ok:false,error:"Risposta del server non valida."});
  });
 });
}
async function restorePlayerSession(){
 if(role!=="player"||!code||!playerId||!socket.connected)return;
 const nickname=localStorage.getItem("tc_nickname_"+code)||"Giocatore";
 const count=localStorage.getItem("tc_cardcount_"+code)||String(playerCards.length||1);
 const result=await request("player:join",{code,nickname,count,playerId});
 if(!result.ok){$("playerStatus").textContent=result.error||"Riconnessione non riuscita.";return;}
 playerCards=result.cards||playerCards;
 drawn=result.game?.drawn||[];
 markedNumbers=result.marks||[];
 $("playerLast").textContent=result.game?.currentNumber??"—";
 if(result.game?.currentNumber!=null)renderSmorfia(result.game.currentNumber);
 renderCards(drawn,markedNumbers);
 $("playerStatus").textContent="Connessione ripristinata. Cartelle sincronizzate.";
}
socket.on("connect",()=>{if(role==="player")restorePlayerSession();});
socket.on("disconnect",()=>{if(role==="player")$("playerStatus").textContent="Connessione interrotta. Riconnessione in corso…";});
function renderSmorfia(number){
 const stageLine=$("smorfiaLine");
 const playerLine=$("playerSmorfia");
 const n=Number(number);
 if(!Number.isInteger(n)||n<1||n>90){
  if(stageLine){stageLine.innerHTML="";stageLine.classList.add("hidden");}
  if(playerLine){playerLine.innerHTML="";playerLine.classList.add("hidden");}
  return;
 }
 const item=window.SMORFIA_DATA&&window.SMORFIA_DATA[n-1];
 if(!item){
  if(stageLine){stageLine.innerHTML="";stageLine.classList.add("hidden");}
  if(playerLine){playerLine.innerHTML="";playerLine.classList.add("hidden");}
  return;
 }
 const meaning=escapeHtml(item.meaning||"");
 const joke=escapeHtml(item.joke||"");
 if(stageLine){
  stageLine.innerHTML='<span class="smorfia-label">SMORFIA NAPOLETANA · '+n+'</span><strong class="smorfia-meaning">'+meaning+'</strong><span class="smorfia-joke">'+joke+'</span>';
  stageLine.classList.remove("hidden");
 }
 if(playerLine){
  playerLine.innerHTML='<strong>'+meaning+'</strong><span>'+joke+'</span>';
  playerLine.classList.remove("hidden");
 }
}

function renderBoard(numbers){
 const set=new Set(numbers||[]),board=$("board"),display=$("drawDisplay");
 board.innerHTML="";
 board.appendChild(display);
 for(let n=1;n<=90;n++){
  const ball=document.createElement("div");
  ball.className="ball"+(set.has(n)?" out":"");
  ball.textContent=n;
  board.appendChild(ball);
 }
}
function renderState(g){
  if(!g)return;
  drawn=g.drawn||[];
  const nearFinishBox=$("nearFinish");
  if(nearFinishBox&&!nearFinishBox.dataset.received)nearFinishBox.classList.add("hidden");
  $("drawCount").textContent=drawn.length+" / 90 estratti";
  $("stageNumber").textContent=g.currentNumber??"?";
  renderSmorfia(g.currentNumber);
  $("stageCaption").textContent=g.status==="suspense"?"IL DESTINO STA DECIDENDO":"SIAMO TUTTI IN ATTESA";
  $("history").innerHTML=drawn.length?drawn.slice(-8).reverse().map(n=>`<span>${n}</span>`).join(""):'<span class="muted">Ancora nessun numero. Che ansia.</span>';
  $("playerCount").textContent=g.players.length;
  $("playerList").innerHTML=g.players.length?g.players.map(p=>`<span class="player-chip">${escapeHtml(p.nickname)} · ${p.cards} cart.</span>`).join(""):'<span class="muted">Aspettiamo i giocatori...</span>';
  const tierOrder={Ambo:1,Terno:2,Quaterna:3,Cinquina:4,TOMBOLA:5};
  const tierClass={Ambo:"ambo",Terno:"terno",Quaterna:"quaterna",Cinquina:"cinquina",TOMBOLA:"tombola"};
  const progress=new Map();
  (g.wins||[]).forEach(w=>{
    const rank=tierOrder[w.tier]||0;
    const prev=progress.get(w.nickname)||{nickname:w.nickname,best:"",rank:0,steps:0,card:w.card,bestWinId:w.id||""};
    prev.steps+=rank;
    if(rank>prev.rank || (rank===prev.rank && w.id)){prev.rank=rank;prev.best=w.tier;prev.card=w.card;prev.bestWinId=w.id||prev.bestWinId;}
    progress.set(w.nickname,prev);
  });
  const leaders=[...progress.values()].sort((x,y)=>y.rank-x.rank||y.steps-x.steps||x.nickname.localeCompare(y.nickname));
  $("wins").innerHTML=leaders.length
    ? '<div class="leaderboard">'+leaders.map((p,i)=>'<button type="button" class="leader-line leader-line-button '+tierClass[p.best]+'" data-win-id="'+escapeHtml(p.bestWinId||"")+'"><span class="leader-position">'+(i+1)+'</span><strong>'+escapeHtml(p.nickname)+'</strong><span class="leader-tier">'+escapeHtml(p.best)+'</span></button>').join("")+'</div>'
    : '<span class="muted">Ancora nessuna vincita. Per ora.</span>';
  $("duration").value=String(g.duration);
  renderBoard(drawn);
  $("drawBtn").disabled=g.status!=="ready"||drawn.length>=90;
  $("drawBtn").textContent=g.status==="suspense"?"⏳ ESTRAZIONE IN CORSO…":drawn.length>=90?"90 NUMERI: SIPARIO":"🎱 ESTRAI IL PROSSIMO NUMERO";
  if(g.status==="suspense"){$("timer").classList.remove("hidden");$("timer").textContent=g.suspense;}
  else $("timer").classList.add("hidden");
}

function drawClassicNumber(){
 if(classicFinished||drawn.length>=90)return;
 const duration=Math.max(5,Number($("duration").value)||5);
 $("drawBtn").disabled=true;$("drawBtn").textContent="⏳ ESTRAZIONE IN CORSO…";
 $("stageCaption").textContent="IL DESTINO STA DECIDENDO";
 let left=duration;$("timer").classList.remove("hidden");$("timer").textContent=left;
 startDrawRoll();
 const tick=()=>{left--;if(left>0){$("timer").textContent=left;classicTimer=setTimeout(tick,1000);return;}
 stopDrawRoll();$("timer").classList.add("hidden");
 const remaining=Array.from({length:90},(_,i)=>i+1).filter(n=>!drawn.includes(n));
 if(!remaining.length){$("hostMessage").textContent="Tutti i 90 numeri sono usciti.";return;}
 const values=new Uint32Array(1);crypto.getRandomValues(values);const number=remaining[values[0]%remaining.length];
 drawn.push(number);lastNumber=number;
 $("stageNumber").textContent=number;renderSmorfia(number);
 $("stageCaption").textContent="IL NUMERO È USCITO. CONTROLLATE LE CARTELLE!";
 $("drawCount").textContent=drawn.length+" / 90 estratti";
 $("history").innerHTML=drawn.slice(-8).reverse().map(n=>"<span>"+n+"</span>").join("");
 renderBoard(drawn);
 $("drawBtn").disabled=drawn.length>=90;
 $("drawBtn").textContent=drawn.length>=90?"90 NUMERI: SIPARIO":"🎱 ESTRAI IL PROSSIMO NUMERO";
 $("hostMessage").textContent="È uscito il "+number+". Segnatelo sulle cartelle!";
 };
 classicTimer=setTimeout(tick,1000);
}

async function inspectWin(winId){
 if(!winId){$("hostMessage").textContent="Questa vincita è precedente all'attivazione della verifica. Le nuove saranno consultabili.";return;}
 const result=await request("host:verifyWin",{code,hostKey,winId});
 if(!result.ok){$("hostMessage").textContent=result.error||"Impossibile verificare la cartella.";return;}
 const {win,card,drawn,winningNumbers,valid}=result;
 const drawnSet=new Set(drawn||[]),winningSet=new Set(winningNumbers||[]);
 $("winCardTitle").textContent=win.nickname+" · "+win.tier;
 $("winCardMeta").textContent="Cartella "+win.card+(win.row?" · Riga "+win.row:"")+" · "+(valid?"PREMIO VERIFICATO":"VERIFICA NON SUPERATA");
 $("winCardGrid").innerHTML=card.map(row=>row.map(n=>{
   if(n===null)return '<span class="win-card-cell blank"></span>';
   const isWinning=winningSet.has(n),isDrawn=drawnSet.has(n);
   return '<span class="win-card-cell '+(isWinning?"decisive":isDrawn?"drawn":"")+'">'+n+'</span>';
 }).join("")).join("");
 $("winCardVerification").className="win-card-verification "+(valid?"verified":"not-verified");
 $("winCardVerification").textContent=valid
   ? "✓ Premio confermato: i numeri evidenziati soddisfano il requisito di "+win.tier+"."
   : "⚠ Attenzione: la combinazione non corrisponde al premio registrato.";
 $("winCardModal").classList.remove("hidden");
}
$("wins").addEventListener("click",event=>{
 const button=event.target.closest("[data-win-id]");
 if(button)inspectWin(button.dataset.winId);
});
document.querySelectorAll("[data-close-win-card]").forEach(el=>el.addEventListener("click",()=>$("winCardModal").classList.add("hidden")));
document.addEventListener("keydown",event=>{if(event.key==="Escape")$("winCardModal").classList.add("hidden");});

function renderCards(available,marks){
  const drawnSet=new Set(available||[]),markedSet=new Set(marks||[]);
  $("cards").innerHTML=playerCards.map((card,i)=>`<article class="ticket"><h3 class="ticket-title">CARTELLA ${i+1}</h3><div class="ticket-grid">${card.flat().map(n=>{
    if(n===null)return '<div class="cell blank" aria-hidden="true"></div>';
    const drawn=drawnSet.has(n),marked=markedSet.has(n);
    return `<button type="button" class="cell number-cell ${marked?"marked":drawn?"drawn":""}" data-number="${n}" ${drawn?"":"disabled"} aria-label="Numero ${n}${marked?", segnato":drawn?", estratto e da segnare":", non ancora estratto"}" aria-pressed="${marked}">${n}</button>`;
  }).join("")}</div></article>`).join("");
}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
$("classicBtn").onclick=()=>{
  role="classic";classicMode=true;classicFinished=false;code=null;hostKey=null;drawn=[];lastNumber=null;
  document.body.classList.add("classic-mode");
  $("roomCode").textContent="CARTELLE STAMPATE";
  $("qr").classList.add("hidden");$("qrPlaceholder").classList.add("hidden");
  $("classicPrizes").classList.remove("hidden");
  $("drawCount").textContent="0 / 90 estratti";
  $("stageNumber").textContent="?";$("stageCaption").textContent="SIAMO TUTTI IN ATTESA";
  $("history").innerHTML='<span class="muted">Ancora nessun numero. Che ansia.</span>';
  $("duration").value="5";$("drawBtn").disabled=false;$("drawBtn").textContent="🎱 ESTRAI IL PROSSIMO NUMERO";
  $("finishBtn").disabled=false;$("newGameBtn").classList.add("hidden");
  $("hostMessage").textContent="MODALITÀ CLASSICA · Usa le cartelle cartacee. Ogni numero viene estratto una sola volta; non è possibile annullare un’estrazione.";
  renderBoard([]);show("host");unlockWinAudio();
  if(ambienceReady&&!ambienceOn)toggleAmbience(true);
 };
 document.querySelectorAll("[data-prize]").forEach(button=>button.addEventListener("click",()=>{
  if(role!=="classic")return;
  const prize=button.dataset.prize;
  const jingles={Cinquina:9,TOMBOLA:10,TOMBOLINO:13};
  if(jingles[prize]!==undefined&&jingleAudio[jingles[prize]]){jingleAudio.forEach(a=>{a.pause();a.currentTime=0;});jingleAudio[jingles[prize]].play().catch(()=>{});}
  $("hostMessage").textContent="🏆 "+prize+" ANNUNCIATO DAL CONDUTTORE · Verifica sulla cartella cartacea.";
 }));
 $("hostBtn").onclick=async()=>{
  role="host"; unlockWinAudio(); if(ambienceReady&&!ambienceOn)toggleAmbience(true); const r=await request("host:create",{});
  if(!r.ok)return alert("Non riesco a creare la partita");
  code=r.code;hostKey=r.hostKey;localStorage.setItem("tc_host",JSON.stringify({code,hostKey}));
  $("roomCode").textContent=code;
  if(r.qr){$("qr").src=r.qr;$("qr").classList.remove("hidden");$("qrPlaceholder").classList.add("hidden");}
  else $("qrPlaceholder").textContent="Condividi il codice "+code;
  show("host");renderState(r.game);
};
$("demoBtn").onclick=async()=>{
  const button=$("demoBtn");unlockWinAudio();button.disabled=true;button.textContent="🎲 PREPARO LA PARTITA…";
  try{
    const r=await request("host:createDemo",{});
    if(!r.ok){$("joinMessage").textContent=r.error||"Non riesco ad avviare la partita di prova.";show("join");return;}
    role="host";code=r.code;hostKey=r.hostKey;localStorage.setItem("tc_host",JSON.stringify({code,hostKey}));
    $("roomCode").textContent=code;
    if(r.qr){$("qr").src=r.qr;$("qr").classList.remove("hidden");$("qrPlaceholder").classList.add("hidden");}
    else {$("qr").classList.add("hidden");$("qrPlaceholder").classList.remove("hidden");$("qrPlaceholder").textContent="Apri il sito sullo smartphone e inserisci il codice "+code;}
    $("hostMessage").textContent="PARTITA DI PROVA · Tu giochi contro Ugo, Letizia, Wanda, Olga, Spartacus, Elsa e Giovanni. Inquadra il QR con il tuo iPhone per entrare con la tua cartella.";
    show("host");renderState(r.game);
  }catch(e){$("joinMessage").textContent="Errore durante la creazione della partita.";show("join");}
  finally{button.disabled=false;button.textContent="🎲 PARTITA DI PROVA";}
};
$("joinBtn").onclick=()=>show("join");
$("enterBtn").onclick=async()=>{
  const c=$("joinCode").value.trim(),nickname=$("nickname").value.trim();
  $("joinMessage").textContent="Un attimo, stiamo preparando le cartelle…";
  const r=await request("player:join",{code:c,nickname,count:$("cardCount").value,playerId:localStorage.getItem("tc_player_"+c)});
  if(!r.ok){$("joinMessage").textContent=r.error;return;}
  role="player";code=c;playerId=r.playerId;playerCards=r.cards;localStorage.setItem("tc_player_"+c,playerId);localStorage.setItem("tc_nickname_"+c,nickname||"Giocatore");localStorage.setItem("tc_cardcount_"+c,$("cardCount").value);
  $("playerName").textContent=escapeHtml(nickname||"Giocatore");$("playerCode").textContent=c;
  drawn=r.game.drawn||[];markedNumbers=r.marks||[];renderCards(drawn,markedNumbers);$("playerLast").textContent=r.game.currentNumber??"—";renderSmorfia(r.game.currentNumber);show("player");
};
let drawRequestPending=false;
$("drawBtn").onclick=async()=>{
  if(drawRequestPending||$("drawBtn").disabled)return;
  unlockWinAudio();
  if(role==="classic"){startDrawRoll();drawClassicNumber();return;}
  drawRequestPending=true;$("drawBtn").disabled=true;
  startDrawRoll();
  try{
   const r=await request("host:draw",{code,hostKey});
   if(!r.ok){stopDrawRoll();$("hostMessage").textContent=r.error;renderState((await request("host:state",{code,hostKey})).game);}
   else $("hostMessage").textContent="Bocce in movimento. Vietato sbirciare.";
  }finally{drawRequestPending=false;}
};
$("duration").onchange=async()=>{if(role==="classic")return;const r=await request("host:duration",{code,hostKey,duration:$("duration").value});if(!r.ok)$("hostMessage").textContent=r.error;};
$("finishBtn").onclick=async()=>{if(!confirm("Vuoi davvero chiudere la partita?"))return;if(role==="classic"){classicFinished=true;if(classicTimer)clearTimeout(classicTimer);stopDrawRoll();$("timer").classList.add("hidden");$("drawBtn").disabled=true;$("hostMessage").textContent="Partita classica chiusa. Nessun altro numero verrà estratto.";$("newGameBtn").classList.remove("hidden");$("finishBtn").disabled=true;return;}const r=await request("host:finish",{code,hostKey});if(r.ok){$("hostMessage").textContent="Partita chiusa. Il banco ringrazia."; $("newGameBtn").classList.remove("hidden"); $("finishBtn").disabled=true;}};
$("newGameBtn").onclick=()=>{if(classicTimer)clearTimeout(classicTimer);classicTimer=null;classicMode=false;classicFinished=false;document.body.classList.remove("classic-mode");$("classicPrizes").classList.add("hidden");localStorage.removeItem("tc_host");role=null;code=null;hostKey=null;playerId=null;playerCards=[];drawn=[];lastNumber=null;$("newGameBtn").classList.add("hidden");$("finishBtn").disabled=false;$("hostMessage").textContent="";show("home");};
socket.on("host:near-finish",candidates=>{
 if(role!=="host")return;
 const box=$("nearFinish");
 if(!box)return;
 box.dataset.received="true";
 if(!Array.isArray(candidates)||!candidates.length){
  box.innerHTML="";
  box.classList.add("hidden");
  return;
 }
 box.innerHTML=candidates.map(candidate=>{
  const label=candidate.missing===1?"MANCA 1 NUMERO":"MANCANO 2 NUMERI";
  return '<span class="near-finish-chip '+(candidate.missing===1?"one-left":"two-left")+'"><strong>'+label+'</strong><span>'+escapeHtml(candidate.nickname)+' · CART. '+candidate.card+'</span></span>';
 }).join("");
 box.classList.remove("hidden");
});
socket.on("game:state",g=>{
 if(!g||g.code!==code)return;
 if(role==="host")renderState(g);
 if(role==="player"){
  const nextDrawn=Array.isArray(g.drawn)?g.drawn:[];
  drawn=nextDrawn;
  if(g.currentNumber!==null&&g.currentNumber!==undefined){
   $("playerLast").textContent=g.currentNumber;
   $("playerStatus").textContent="È USCITO IL "+g.currentNumber+"! Controlla le cartelle.";
   renderSmorfia(g.currentNumber);
  }
  renderCards(drawn,markedNumbers);
 }
});
socket.on("draw:tick",d=>{if(role==="host"){$("timer").classList.remove("hidden");$("timer").textContent=d.seconds;}if(role==="player"){$("playerTimer").classList.remove("hidden");$("playerTimer").textContent=d.seconds;$("playerStatus").textContent="SUSPENSE! Il numero sta arrivando…";}});
socket.on("draw:suspense",d=>{if(role==="player"){$("playerTimer").classList.remove("hidden");$("playerTimer").textContent=d.seconds;$("playerStatus").textContent="NON URLARE ANCORA. NON È USCITO."; }});
socket.on("draw:revealed",d=>{stopDrawRoll();drawn=d.drawn;lastNumber=d.number;if(role==="player"){$("playerTimer").classList.add("hidden");$("playerStatus").textContent="È USCITO IL "+d.number+"! Controlla le cartelle."; $("playerLast").textContent=d.number;renderSmorfia(d.number);drawn=d.drawn||[];renderCards(drawn,markedNumbers);}if(role==="host"){$("stageNumber").textContent=d.number;$("stageCaption").textContent="IL NUMERO È USCITO. E MO' PAGATE.";}});
socket.on("player:cards",d=>{if(role==="player"){playerCards=d.cards;drawn=d.drawn||drawn;markedNumbers=d.marks||[];renderCards(drawn,markedNumbers);}});
$("cards").addEventListener("click",async event=>{
 const button=event.target.closest("button.number-cell");
 if(!button||button.disabled||role!=="player")return;
 button.disabled=true;
 const number=Number(button.dataset.number);
 const result=await request("player:mark",{code,playerId,number});
 if(!result.ok){
  $("playerStatus").textContent=result.error||"Non è stato possibile segnare il numero.";
  button.disabled=false;
  return;
 }
 markedNumbers=result.marks||[];
 renderCards(drawn,markedNumbers);
});
/* Cinque segnali sonori sintetizzati per i traguardi: nessun MP3 esterno. */
let winAudioContext=null,winSoundsEnabled=true,winSoundQueue=Promise.resolve();
const winMelodies={
 Ambo:[{f:784,d:.14},{f:988,d:.20}],
 Terno:[{f:523,d:.13},{f:659,d:.13},{f:784,d:.24}],
 Quaterna:[{f:523,d:.12},{f:659,d:.12},{f:784,d:.12},{f:1047,d:.28}],
 Cinquina:[{f:392,d:.16},{f:523,d:.16},{f:659,d:.16},{f:784,d:.16},{f:1047,d:.34}],
 TOMBOLA:[{f:523,d:.16},{f:659,d:.16},{f:784,d:.16},{f:1047,d:.20},{f:1319,d:.22},{f:1568,d:.48}]
};
async function unlockWinAudio(){
 try{
  const AudioCtx=window.AudioContext||window.webkitAudioContext;
  if(!AudioCtx)return false;
  if(!winAudioContext)winAudioContext=new AudioCtx();
  if(winAudioContext.state==="suspended")await winAudioContext.resume();
  return winAudioContext.state==="running";
 }catch(e){return false;}
}
function playWinMelody(tier){
 if(!winSoundsEnabled||!winAudioContext||winAudioContext.state!=="running")return;
 const notes=winMelodies[tier];if(!notes)return;
 const ctx=winAudioContext;let at=ctx.currentTime+.035;
 const wave=tier==="TOMBOLA"?"triangle":tier==="Cinquina"?"sawtooth":"sine";
 notes.forEach((note,index)=>{
  const osc=ctx.createOscillator(),gain=ctx.createGain();
  osc.type=wave;osc.frequency.setValueAtTime(note.f,at);
  if(tier==="TOMBOLA"&&index===notes.length-1)osc.frequency.exponentialRampToValueAtTime(note.f*1.5,at+note.d);
  gain.gain.setValueAtTime(.0001,at);
  gain.gain.exponentialRampToValueAtTime(tier==="TOMBOLA" ? 0.16 : 0.11,at+.018);
  gain.gain.exponentialRampToValueAtTime(.0001,at+note.d);
  osc.connect(gain);gain.connect(ctx.destination);
  osc.start(at);osc.stop(at+note.d+.025);
  at+=note.d+.055;
 });
}
function queueWinSounds(wins){
 if(!winSoundsEnabled||role!=="host"||!Array.isArray(wins))return;
 winSoundQueue=winSoundQueue.then(async()=>{
  for(const win of wins){
   if(!winSoundsEnabled)break;
   playWinMelody(win.tier);
   const duration=(winMelodies[win.tier]||[]).reduce((sum,n)=>sum+n.d+.055,0);
   await new Promise(resolve=>setTimeout(resolve,(duration+.18)*1000));
  }
 }).catch(()=>{});
}
const winSoundToggle=$("winSoundToggle");
if(winSoundToggle)winSoundToggle.onclick=()=>{
 winSoundsEnabled=!winSoundsEnabled;
 winSoundToggle.textContent=winSoundsEnabled?"🔔 SUONI ON":"🔕 SUONI OFF";
 winSoundToggle.setAttribute("aria-pressed",String(winSoundsEnabled));
 if(!winSoundsEnabled)winSoundQueue=Promise.resolve();
 else unlockWinAudio();
};
socket.on("game:wins",wins=>{
 const summary=wins.map(w=>w.nickname+" ha fatto "+w.tier+"!").join(" · ");
 if(role==="player")$("playerWins").textContent="🏆 "+summary;
 if(role==="host"){$("hostMessage").textContent="🏆 "+summary;queueWinSounds(wins);}
});

const jingleSources=["/sounds/01-alleluja.mp3","/sounds/02-applausi.m4a","/sounds/03-deleterio.mp3","/sounds/04-numero-ingrato.mp3","/sounds/05-radetzky-march.mp3","/sounds/06-sigla-cazzara-lunga.mp3","/sounds/07-sigla-cazzara-breve.mp3","/sounds/08-vaffa.mp3","/sounds/09-warning.mp3","/sounds/cinquina_bcetto_def.mp3","/sounds/11-tombola.mp3","/sounds/le madonne_1 (mp3cut.net).mp3","/sounds/wilma.m4a","/sounds/tombolino%20(mp3cut.net).m4a"];
const jingleAudio=jingleSources.map((src,index)=>{const audio=new Audio(src);audio.preload="auto";if(index===8)audio.volume=0.4;return audio;});
const jingleButtons=[...document.querySelectorAll("[data-jingle]")];
function stopJingles(){
 jingleAudio.forEach(audio=>{audio.pause();audio.currentTime=0;});
 jingleButtons.forEach(button=>{
  button.classList.remove("is-playing");
  if(button.dataset.originalLabel)button.textContent=button.dataset.originalLabel;
 });
}
jingleButtons.forEach(button=>{
 button.dataset.originalLabel=button.textContent;
 button.addEventListener("click",()=>{
  const index=Number(button.dataset.jingle.replace("jingle",""))-1;
  const audio=jingleAudio[index];
  if(!audio){$("hostMessage").textContent="Suono non disponibile.";return;}
  if(!audio.paused){
   stopJingles();
   $("hostMessage").textContent="Suono interrotto.";
   return;
  }
  stopJingles();
  audio.currentTime=0;
  audio.play().then(()=>{
   button.classList.add("is-playing");
   button.textContent="■ STOP · "+button.dataset.originalLabel.replace(/^▶\\s*/,"");
   $("hostMessage").textContent="Riproduzione: "+button.dataset.originalLabel.replace(/^▶\\s*/,"");
  }).catch(()=>{
   stopJingles();
   $("hostMessage").textContent="Impossibile riprodurre il suono. Riprova con un clic.";
  });
  audio.onended=()=>stopJingles();
 });
});


/* Sottofondo ambientale: memorizzazione locale IndexedDB, loop e volume contenuto. */
const ambienceAudio=new Audio();
ambienceAudio.loop=true;
ambienceAudio.volume=0.10;
let ambienceReady=false, ambienceOn=false, ambienceObjectUrl=null;
const ambienceDB= new Promise((resolve,reject)=>{
 const req=indexedDB.open("tombola-cazzara-audio",1);
 req.onupgradeneeded=()=>req.result.createObjectStore("sounds");
 req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
});
async function saveAmbience(blob){
 const db=await ambienceDB;
 await new Promise((resolve,reject)=>{const tx=db.transaction("sounds","readwrite");tx.objectStore("sounds").put(blob,"ambience");tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});
}
async function loadAmbience(){
 try{
  const db=await ambienceDB;
  const blob=await new Promise((resolve,reject)=>{const tx=db.transaction("sounds","readonly");const req=tx.objectStore("sounds").get("ambience");req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  if(blob){setAmbienceSource(blob);$("ambienceStatus").textContent="Traccia già caricata e ricordata su questo browser";}
 }catch(e){$("ambienceStatus").textContent="Carica il file audio per attivare il sottofondo";}
}
function setAmbienceSource(blob){
 if(ambienceObjectUrl)URL.revokeObjectURL(ambienceObjectUrl);
 ambienceObjectUrl=URL.createObjectURL(blob);ambienceAudio.src=ambienceObjectUrl;ambienceReady=true;
}
async function toggleAmbience(force){
 if(!ambienceReady){$("ambienceStatus").textContent="Prima carica il file suspense.m4a";return;}
 const next=typeof force==="boolean"?force:!ambienceOn;
 if(next){
  try{await ambienceAudio.play();ambienceOn=true;$("ambienceToggle").textContent="♫ SUONO ON · SPEGNI";$("ambienceToggle").setAttribute("aria-pressed","true");$("ambienceStatus").textContent="Sottofondo in riproduzione continua";}
  catch(e){ambienceOn=false;$("ambienceStatus").textContent="Premi di nuovo SUONO ON per consentire la riproduzione";}
 }else{ambienceAudio.pause();ambienceOn=false;$("ambienceToggle").textContent="♫ SUONO OFF · ATTIVA";$("ambienceToggle").setAttribute("aria-pressed","false");$("ambienceStatus").textContent="Sottofondo disattivato";}
}
$("ambienceFile").addEventListener("change",async()=>{
 const file=$("ambienceFile").files&&$("ambienceFile").files[0];if(!file)return;
 if(!file.type.startsWith("audio/")&&!/\.(m4a|mp3|wav|ogg)$/i.test(file.name)){$("ambienceStatus").textContent="Formato audio non riconosciuto";return;}
 setAmbienceSource(file);
 try{await saveAmbience(file);$("ambienceStatus").textContent="Traccia salvata su questo browser · loop attivo";await toggleAmbience(true);}
 catch(e){$("ambienceStatus").textContent="Traccia caricata solo per questa sessione";}
});
$("ambienceToggle").addEventListener("click",()=>toggleAmbience());
$("ambienceVolume").addEventListener("input",e=>{ambienceAudio.volume=Number(e.target.value)/100;});
loadAmbience();

const params=new URLSearchParams(location.search);if(params.get("join")){$("joinCode").value=params.get("join");show("join");}
const saved=localStorage.getItem("tc_host");if(saved){try{const s=JSON.parse(saved);socket.on("connect",async()=>{
 if(role==="player"||role==="classic")return;
 const resumed=await request("host:resume",s);
 if(!resumed.ok){$("hostMessage").textContent=resumed.error||"Riconnessione della regia non riuscita.";return;}
 role="host";classicMode=false;code=s.code;hostKey=s.hostKey;
 $("roomCode").textContent=code;show("host");renderState(resumed.game);
 if(resumed.game?.status==="suspense"){
  $("hostMessage").textContent="Connessione ripristinata: estrazione in corso, attendo il numero dal server.";
  startDrawRoll();
 }else{
  stopDrawRoll();
  $("hostMessage").textContent="Connessione ripristinata. Regia sincronizzata con il server.";
 }
 });}catch(e){}}
