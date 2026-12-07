const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const QRCode = require("qrcode");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");
const AdmZip = require("adm-zip");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });
const PORT = process.env.PORT || 10000;
const games = new Map();

// Estrae una sola volta i nove jingle caricati nel repository, prima di esporre la cartella pubblica.
const soundArchive = path.join(__dirname, "tombola-cazzara-suoni.zip");
const publicDir = path.join(__dirname, "public");
if (fs.existsSync(soundArchive)) {
  try {
    new AdmZip(soundArchive).extractAllTo(publicDir, true);
    console.log("Tombola Cazzara: nove jingle pronti in /sounds");
  } catch (error) {
    console.error("Errore estrazione archivio jingle:", error.message);
  }
}
app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_req, res) => res.json({ ok: true, app: "Tombola Cazzara" }));

function code6() { return String(crypto.randomInt(100000, 1000000)); }
function shuffle(a) { for (let i=a.length-1;i>0;i--) { const j=crypto.randomInt(i+1); [a[i],a[j]]=[a[j],a[i]]; } return a; }
function makeCard() {
  let matrix, counts;
  for (let tries=0; tries<2000; tries++) {
    matrix = Array.from({length:3},()=>Array(9).fill(false));
    counts = Array(9).fill(0);
    for (let r=0;r<3;r++) {
      const cols = shuffle([...Array(9).keys()].filter(c=>counts[c]<3)).slice(0,5);
      cols.forEach(c=>{ matrix[r][c]=true; counts[c]++; });
    }
    if (counts.every(n=>n>=1 && n<=3)) break;
  }
  if (!counts || !counts.every(n=>n>=1 && n<=3)) {
    throw new Error("Impossibile generare una cartella valida dopo 2000 tentativi");
  }
  const card = matrix.map(row=>row.map(()=>null));
  for (let c=0;c<9;c++) {
    const min = c===0 ? 1 : c*10;
    const max = c===8 ? 90 : c*10+9;
    const nums = shuffle(Array.from({length:max-min+1},(_,i)=>min+i)).slice(0,counts[c]).sort((a,b)=>a-b);
    const rows = [0,1,2].filter(r=>matrix[r][c]);
    rows.forEach((r,i)=>card[r][c]=nums[i]);
  }
  return card;
}
function cardKey(card) {
  return card.flat().map(n=>n===null?"":n).join(",");
}
function makeUniqueCard(usedCards) {
  // La combinazione è casuale; si rigenera soltanto se è già stata assegnata nella stessa partita.
  for (let attempt=0; attempt<10000; attempt++) {
    const card=makeCard();
    const key=cardKey(card);
    if (!usedCards.has(key)) {
      usedCards.add(key);
      return card;
    }
  }
  throw new Error("Impossibile generare una cartella univoca per questa partita");
}
function usedCardsInGame(players) {
  const used=new Set();
  for (const player of players.values()) {
    for (const card of player.cards) used.add(cardKey(card));
  }
  return used;
}
function publicGame(g) {
  return {
    code:g.code, status:g.status, duration:g.duration, drawn:g.drawn,
    currentNumber:g.currentNumber, suspense:g.suspense, players:[...g.players.values()].map(p=>({id:p.id,nickname:p.nickname,cards:p.cards.length})),
    wins:g.wins
  };
}
function nearFinishPlayers(g) {
  const drawn=new Set(g.drawn);
  const candidates=[];
  for (const p of g.players.values()) {
    p.cards.forEach((card,index)=>{
      const numbers=card.flat().filter(n=>n!==null);
      const missing=numbers.filter(n=>!drawn.has(n)).length;
      if (missing===1 || missing===2) {
        candidates.push({nickname:p.nickname,card:index+1,missing});
      }
    });
  }
  return candidates.sort((a,b)=>a.missing-b.missing||a.nickname.localeCompare(b.nickname)||a.card-b.card);
}
function emitState(g) {
  io.to(g.code).emit("game:state", publicGame(g));
  if (g.hostSocket) io.to(g.hostSocket).emit("host:near-finish", nearFinishPlayers(g));
  for (const p of g.players.values()) {
    const s=io.sockets.sockets.get(p.socketId);
    if (s) s.emit("player:cards", { cards:p.cards, drawn:g.drawn, marks:p.marks||[] });
  }
}
function evaluate(g) {
  const wins=[];
  for (const p of g.players.values()) {
    p.cards.forEach((card,ci)=>{
      for (let r=0;r<3;r++) {
        const hit=card[r].filter(n=>n!==null && g.drawn.includes(n)).length;
        for (const [tier,needed] of [["Ambo",2],["Terno",3],["Quaterna",4],["Cinquina",5]]) {
          const key=ci+":"+r+":"+tier;
          if (hit>=needed && !g.claimed.has(p.id+":"+key)) {
            g.claimed.add(p.id+":"+key);
            wins.push({id:crypto.randomUUID(),playerId:p.id,nickname:p.nickname,card:ci+1,tier,row:r+1});
          }
        }
      }
      const total=card.flat().filter(n=>n!==null).length;
      const hit=card.flat().filter(n=>n!==null && g.drawn.includes(n)).length;
      const key=ci+":tombola";
      if (hit===total && !g.claimed.has(p.id+":"+key)) {
        g.claimed.add(p.id+":"+key);
        wins.push({id:crypto.randomUUID(),playerId:p.id,nickname:p.nickname,card:ci+1,tier:"TOMBOLA"});
      }
    });
  }
  if (wins.length) {
    g.wins.push(...wins);
    io.to(g.code).emit("game:wins", wins);
  }
}
function finishDraw(g) {
  if (!g.pendingNumber) return;
  const n=g.pendingNumber;
  g.pendingNumber=null; g.timerEndsAt=null; g.suspense=0;
  g.drawn.push(n); g.currentNumber=n; g.status="ready";
  io.to(g.code).emit("draw:revealed",{number:n,drawn:g.drawn});
  evaluate(g); emitState(g);
}
function startDraw(g) {
  if (g.status!=="ready" || g.drawn.length>=90) return false;
  const remaining=Array.from({length:90},(_,i)=>i+1).filter(n=>!g.drawn.includes(n));
  g.pendingNumber=remaining[crypto.randomInt(remaining.length)];
  g.status="suspense";
  g.timerEndsAt=Date.now()+g.duration*1000;
  g.suspense=g.duration;
  io.to(g.code).emit("draw:suspense",{seconds:g.duration});
  g.timer=setInterval(()=>{
    const left=Math.max(0,Math.ceil((g.timerEndsAt-Date.now())/1000));
    g.suspense=left;
    io.to(g.code).emit("draw:tick",{seconds:left});
    if (left<=0) { clearInterval(g.timer); finishDraw(g); }
  },1000);
  emitState(g);
  return true;
}

io.on("connection", socket => {
  socket.on("host:create", async (_data, cb) => {
    let code=code6(); while(games.has(code)) code=code6();
    const hostKey=crypto.randomBytes(18).toString("hex");
    const g={code,hostKey,hostSocket:socket.id,status:"ready",duration:15,drawn:[],currentNumber:null,suspense:0,pendingNumber:null,timer:null,timerEndsAt:null,players:new Map(),wins:[],claimed:new Set()};
    games.set(code,g); socket.join(code);
    const joinUrl=process.env.PUBLIC_URL ? process.env.PUBLIC_URL.replace(/\/$/,"")+"/?join="+code : "";
    let qr=null; if(joinUrl) qr=await QRCode.toDataURL(joinUrl,{width:260,margin:1});
    cb({ok:true,code,hostKey,joinUrl,qr,game:publicGame(g)});
  });
  socket.on("host:createDemo", async (_data, cb) => {
    let code=code6(); while(games.has(code)) code=code6();
    const hostKey=crypto.randomBytes(18).toString("hex");
    const names=["Ugo","Letizia","Wanda","Olga","Spartacus","Elsa","Giovanni"];
    const players=new Map();
    const usedCards=new Set();
    for(const nickname of names){
      const id=crypto.randomUUID();
      players.set(id,{id,nickname,cards:[makeUniqueCard(usedCards)],marks:[],socketId:null,isBot:true});
    }
    const g={code,hostKey,hostSocket:socket.id,status:"ready",duration:5,drawn:[],currentNumber:null,suspense:0,pendingNumber:null,timer:null,timerEndsAt:null,players,wins:[],claimed:new Set(),demo:true};
    games.set(code,g);socket.join(code);
    const joinUrl=process.env.PUBLIC_URL ? process.env.PUBLIC_URL.replace(/\/$/,"")+"/?join="+code : "";
    let qr=null;if(joinUrl)qr=await QRCode.toDataURL(joinUrl,{width:260,margin:1});
    cb({ok:true,code,hostKey,joinUrl,qr,game:publicGame(g)});
  });
  socket.on("host:verifyWin", ({code,hostKey,winId},cb) => {
    const g=games.get(String(code||""));
    if(!g || g.hostKey!==hostKey || g.hostSocket!==socket.id) return cb({ok:false,error:"Solo la console della partita può verificare le vincite"});
    const win=g.wins.find(item=>item.id===String(winId||""));
    if(!win) return cb({ok:false,error:"Vincita non trovata nella partita"});
    const p=g.players.get(win.playerId);
    if(!p || !p.cards[win.card-1]) return cb({ok:false,error:"Cartella del giocatore non disponibile"});
    const card=p.cards[win.card-1];
    const drawnSet=new Set(g.drawn);
    let winningNumbers=[];
    let valid=false;
    if(win.tier==="TOMBOLA"){
      winningNumbers=card.flat().filter(n=>n!==null);
      valid=winningNumbers.every(n=>drawnSet.has(n));
    } else {
      const rowIndex=Number(win.row)-1;
      if(rowIndex<0 || rowIndex>2) return cb({ok:false,error:"Riga della vincita non valida"});
      const row=card[rowIndex].filter(n=>n!==null);
      winningNumbers=row.filter(n=>drawnSet.has(n));
      const needed={Ambo:2,Terno:3,Quaterna:4,Cinquina:5}[win.tier]||99;
      valid=winningNumbers.length>=needed;
    }
    cb({ok:true,win:{nickname:win.nickname,tier:win.tier,card:win.card,row:win.row},card,drawn:g.drawn,winningNumbers,valid});
  });
  socket.on("host:resume", ({code,hostKey},cb) => {
    const g=games.get(String(code||""));
    if(!g || g.hostKey!==hostKey) return cb({ok:false,error:"Sessione organizzatore non valida"});
    g.hostSocket=socket.id; socket.join(g.code); cb({ok:true,game:publicGame(g)}); emitState(g);
  });
  socket.on("player:join", ({code,nickname,count,playerId},cb) => {
    const g=games.get(String(code||"").trim());
    if(!g) return cb({ok:false,error:"Codice partita non trovato"});
    if(g.status==="finished") return cb({ok:false,error:"Questa partita è terminata"});
    const id=playerId && g.players.has(playerId) ? playerId : crypto.randomUUID();
    let p=g.players.get(id);
    if(!p) {
      const n=Math.max(1,Math.min(2,Number(count)||1));
      const usedCards=usedCardsInGame(g.players);
      const cards=Array.from({length:n},()=>makeUniqueCard(usedCards));
      p={id,nickname:String(nickname||"Giocatore").trim().slice(0,22)||"Giocatore",cards,marks:[],socketId:socket.id};
      g.players.set(id,p);
    } else p.socketId=socket.id;
    socket.join(g.code);
    cb({ok:true,playerId:id,cards:p.cards,marks:p.marks||[],game:publicGame(g)});
    emitState(g);
  });
  socket.on("player:mark", ({code,playerId,number},cb) => {
    const g=games.get(String(code||"").trim());
    if(!g || g.status==="finished") return cb({ok:false,error:"La partita non è disponibile"});
    const p=g.players.get(String(playerId||""));
    if(!p || p.socketId!==socket.id) return cb({ok:false,error:"Giocatore non riconosciuto"});
    const n=Number(number);
    if(!Number.isInteger(n) || n<1 || n>90 || !g.drawn.includes(n))
      return cb({ok:false,error:"Questo numero non è ancora stato estratto"});
    if(!p.cards.some(card=>card.flat().includes(n)))
      return cb({ok:false,error:"Questo numero non compare nelle tue cartelle"});
    p.marks=p.marks||[];
    if(p.marks.includes(n)) p.marks=p.marks.filter(value=>value!==n);
    else p.marks.push(n);
    socket.emit("player:cards",{cards:p.cards,drawn:g.drawn,marks:p.marks});
    cb({ok:true,marks:p.marks});
  });
  socket.on("host:duration", ({code,hostKey,duration},cb) => {
    const g=games.get(String(code||""));
    if(!g || g.hostKey!==hostKey || g.status==="suspense") return cb({ok:false,error:"Non è possibile modificare ora il timer"});
    g.duration=Math.max(5,Math.min(60,Number(duration)||15)); emitState(g); cb({ok:true,duration:g.duration});
  });
  socket.on("host:draw", ({code,hostKey},cb) => {
    const g=games.get(String(code||""));
    if(!g || g.hostKey!==hostKey) return cb({ok:false,error:"Autorizzazione non valida"});
    if(!startDraw(g)) return cb({ok:false,error:"Attendi la conclusione dell'estrazione precedente"});
    cb({ok:true});
  });
  socket.on("host:finish", ({code,hostKey},cb) => {
    const g=games.get(String(code||""));
    if(!g || g.hostKey!==hostKey) return cb({ok:false,error:"Autorizzazione non valida"});
    if(g.timer) clearInterval(g.timer);
    if(g.status==="suspense") finishDraw(g);
    g.status="finished"; emitState(g); cb({ok:true});
  });
  socket.on("disconnect",()=>{ for(const g of games.values()) for(const p of g.players.values()) if(p.socketId===socket.id) p.socketId=null; });
});

server.listen(PORT,"0.0.0.0",()=>console.log("Tombola Cazzara live server on "+PORT));
