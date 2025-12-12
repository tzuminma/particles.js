(() => {
  const state = {
    ws: null,
    playerId: null,
    roomId: '',
    hostId: null,
    step: 0,
    expected: 'text'
  };

  const dom = {
    connectionStatus: document.getElementById('connection-status'),
    assignmentStatus: document.getElementById('assignment-status'),
    joinBtn: document.getElementById('join-btn'),
    startBtn: document.getElementById('start-btn'),
    playAgainBtn: document.getElementById('play-again'),
    leaveBtn: document.getElementById('leave-btn'),
    playerName: document.getElementById('player-name'),
    roomInput: document.getElementById('room-id'),
    roomLabel: document.getElementById('room-label'),
    playerList: document.getElementById('player-list'),
    playerCount: document.getElementById('player-count'),
    connectionCard: document.getElementById('connection-card'),
    lobbyCard: document.getElementById('lobby-card'),
    assignmentCard: document.getElementById('assignment-card'),
    revealCard: document.getElementById('reveal-card'),
    assignmentLabel: document.getElementById('assignment-label'),
    previousWrapper: document.getElementById('previous-wrapper'),
    previousContent: document.getElementById('previous-content'),
    textEntry: document.getElementById('text-entry'),
    drawEntry: document.getElementById('draw-entry'),
    textInput: document.getElementById('text-input'),
    stepLabel: document.getElementById('step-label'),
    entryForm: document.getElementById('entry-form'),
    submitBtn: document.getElementById('submit-btn'),
    canvas: document.getElementById('draw-canvas'),
    clearCanvas: document.getElementById('clear-canvas'),
    chains: document.getElementById('chains')
  };

  const ctx = dom.canvas.getContext('2d');
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#38bdf8';
  clearDrawing();

  let drawing = false;
  let lastPoint = null;

  function clearDrawing() {
    ctx.fillStyle = '#0b1221';
    ctx.fillRect(0, 0, dom.canvas.width, dom.canvas.height);
  }

  function pointerPos(evt) {
    const rect = dom.canvas.getBoundingClientRect();
    const x = (evt.touches ? evt.touches[0].clientX : evt.clientX) - rect.left;
    const y = (evt.touches ? evt.touches[0].clientY : evt.clientY) - rect.top;
    return { x: (x * dom.canvas.width) / rect.width, y: (y * dom.canvas.height) / rect.height };
  }

  function startDraw(evt) {
    if (state.expected !== 'drawing') return;
    drawing = true;
    lastPoint = pointerPos(evt);
  }

  function moveDraw(evt) {
    if (!drawing) return;
    const point = pointerPos(evt);
    ctx.beginPath();
    ctx.moveTo(lastPoint.x, lastPoint.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    lastPoint = point;
  }

  function endDraw() {
    drawing = false;
  }

  dom.canvas.addEventListener('mousedown', startDraw);
  dom.canvas.addEventListener('touchstart', startDraw);
  dom.canvas.addEventListener('mousemove', moveDraw);
  dom.canvas.addEventListener('touchmove', moveDraw);
  dom.canvas.addEventListener('mouseup', endDraw);
  dom.canvas.addEventListener('touchend', endDraw);
  dom.clearCanvas.addEventListener('click', clearDrawing);

  dom.joinBtn.addEventListener('click', connect);
  dom.startBtn.addEventListener('click', startGame);
  dom.playAgainBtn.addEventListener('click', resetToLobby);
  dom.leaveBtn.addEventListener('click', resetToLobby);
  dom.entryForm.addEventListener('submit', handleSubmit);

  function connect() {
    if (state.ws) {
      state.ws.close();
    }
    const name = dom.playerName.value.trim() || '玩家';
    const roomId = (dom.roomInput.value.trim() || '').toUpperCase();
    const wsUrl = `${location.origin.replace('http', 'ws')}`;
    state.ws = new WebSocket(wsUrl);
    state.ws.addEventListener('open', () => {
      dom.connectionStatus.textContent = '已連線，等待玩家加入...';
      state.ws.send(
        JSON.stringify({
          type: 'join',
          name,
          roomId
        })
      );
    });
    state.ws.addEventListener('close', () => {
      dom.connectionStatus.textContent = '連線已關閉';
      dom.connectionStatus.classList.add('error');
    });
    state.ws.addEventListener('message', handleMessage);
  }

  function handleMessage(event) {
    const data = JSON.parse(event.data);
    if (data.type === 'error') {
      dom.connectionStatus.textContent = data.message;
      dom.connectionStatus.classList.add('error');
      return;
    }

    if (data.type === 'joined') {
      state.playerId = data.playerId;
      state.roomId = data.roomId;
      state.hostId = data.hostId;
      dom.roomLabel.textContent = data.roomId;
      dom.connectionCard.hidden = true;
      dom.lobbyCard.hidden = false;
      updatePlayers(data.players);
    }

    if (data.type === 'player_update') {
      state.hostId = data.hostId;
      state.roomId = data.roomId;
      updatePlayers(data.players);
    }

    if (data.type === 'state') {
      dom.lobbyCard.hidden = true;
      dom.assignmentCard.hidden = false;
      dom.revealCard.hidden = true;
      state.step = data.step;
    }

    if (data.type === 'assignment') {
      state.expected = data.expected;
      state.step = data.step;
      dom.stepLabel.textContent = data.step;
      dom.assignmentLabel.textContent =
        data.expected === 'text' ? '請用文字描述畫面' : '請用畫筆描繪文字';
      dom.assignmentStatus.textContent = '';
      dom.submitBtn.disabled = false;
      dom.textInput.value = '';
      clearDrawing();

      dom.textEntry.hidden = data.expected !== 'text';
      dom.drawEntry.hidden = data.expected !== 'drawing';

      if (data.previous) {
        dom.previousWrapper.hidden = false;
        dom.previousContent.innerHTML = '';
        const label = document.createElement('p');
        label.textContent = `來自 ${data.previous.authorName} 的 ${data.previous.type === 'text' ? '敘述' : '畫作'}`;
        dom.previousContent.appendChild(label);
        if (data.previous.type === 'text') {
          const text = document.createElement('p');
          text.textContent = data.previous.content;
          dom.previousContent.appendChild(text);
        } else {
          const img = document.createElement('img');
          img.src = data.previous.content;
          img.alt = '上一位的畫作';
          dom.previousContent.appendChild(img);
        }
      } else {
        dom.previousWrapper.hidden = true;
      }
    }

    if (data.type === 'reveal') {
      dom.assignmentCard.hidden = true;
      dom.revealCard.hidden = false;
      renderChains(data.chains);
    }
  }

  function updatePlayers(players) {
    dom.playerList.innerHTML = '';
    players.forEach((p) => {
      const li = document.createElement('li');
      li.textContent = p.name;
      if (p.id === state.hostId) {
        li.classList.add('host');
        li.textContent += '（房主）';
      }
      if (p.id === state.playerId) {
        li.textContent += '（我）';
      }
      dom.playerList.appendChild(li);
    });
    dom.playerCount.textContent = players.length;
    dom.startBtn.disabled = !(state.playerId === state.hostId && players.length >= 3);
  }

  function startGame() {
    state.ws?.send(JSON.stringify({ type: 'start', roomId: state.roomId, playerId: state.playerId }));
  }

  function handleSubmit(evt) {
    evt.preventDefault();
    if (!state.ws || dom.submitBtn.disabled) return;
    dom.submitBtn.disabled = true;

    let content = '';
    if (state.expected === 'text') {
      content = dom.textInput.value.trim();
      if (!content) {
        dom.assignmentStatus.textContent = '請先輸入內容再送出。';
        dom.submitBtn.disabled = false;
        return;
      }
    } else {
      content = dom.canvas.toDataURL('image/png');
    }

    state.ws.send(
      JSON.stringify({
        type: 'submit',
        roomId: state.roomId,
        playerId: state.playerId,
        content,
        entryType: state.expected
      })
    );
    dom.assignmentStatus.textContent = '已送出，等待其他玩家...';
  }

  function renderChains(chains) {
    dom.chains.innerHTML = '';
    chains.forEach((chain) => {
      const wrap = document.createElement('div');
      wrap.className = 'chain';
      const title = document.createElement('h3');
      title.textContent = `${chain.ownerName} 的故事`; 
      wrap.appendChild(title);

      const steps = document.createElement('div');
      steps.className = 'chain-steps';
      chain.entries.forEach((entry, index) => {
        const step = document.createElement('div');
        step.className = 'chain-step';
        const author = document.createElement('strong');
        author.textContent = `步驟 ${index + 1}`;
        step.appendChild(author);
        if (entry.type === 'text') {
          const text = document.createElement('p');
          text.textContent = entry.content;
          step.appendChild(text);
        } else {
          const img = document.createElement('img');
          img.src = entry.content;
          img.alt = '繪圖';
          img.style.maxWidth = '100%';
          img.style.borderRadius = '8px';
          step.appendChild(img);
        }
        steps.appendChild(step);
      });
      wrap.appendChild(steps);
      dom.chains.appendChild(wrap);
    });
  }

  function resetToLobby() {
    dom.connectionCard.hidden = false;
    dom.lobbyCard.hidden = true;
    dom.assignmentCard.hidden = true;
    dom.revealCard.hidden = true;
    dom.connectionStatus.textContent = '';
    dom.assignmentStatus.textContent = '';
    if (state.ws) {
      state.ws.close();
      state.ws = null;
    }
  }
})();
