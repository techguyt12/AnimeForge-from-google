import { createDialogShell, StudioModalBridge } from "./dialogShell";

export function createCollabModal(bridge: StudioModalBridge) {
  const collabDialog = createDialogShell("collabModal", "Live Multi-User Studio (WebSocket)");
  const roomInput = document.createElement("input");
  roomInput.type = "text";
  roomInput.placeholder = "Room ID (e.g. studio-cut-01)";
  roomInput.setAttribute("aria-label", "Collaboration room ID");
  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.placeholder = "Your artist name";
  nameInput.setAttribute("aria-label", "Your artist name");
  const collabPeers = document.createElement("div");
  collabPeers.style.display = "flex";
  collabPeers.style.flexWrap = "wrap";
  collabPeers.style.gap = "6px";
  const collabActions = document.createElement("div");
  collabActions.className = "af-btn-row";
  const joinBtn = document.createElement("button");
  joinBtn.type = "button";
  joinBtn.className = "primary";
  joinBtn.textContent = "Connect Room";
  const leaveBtn = document.createElement("button");
  leaveBtn.type = "button";
  leaveBtn.className = "danger";
  leaveBtn.textContent = "Disconnect";
  collabActions.append(joinBtn, leaveBtn);
  collabDialog.body.append(
    Object.assign(document.createElement("div"), {
      textContent: "Join the same Room ID across tabs or browsers to sync strokes, frames, and live cursors over WebSockets.",
      className: "af-muted",
    }),
    roomInput,
    nameInput,
    collabActions,
    collabPeers
  );

  function refresh() {
    const st = bridge.getCollabState();
    roomInput.value = st.roomId;
    nameInput.value = st.artistName;
    joinBtn.textContent = st.connected ? "Reconnect" : "Connect Room";
    leaveBtn.disabled = !st.connected;
    collabPeers.innerHTML = "";
    if (!st.connected) {
      const msg = document.createElement("span");
      msg.className = "af-muted";
      msg.textContent = "Not connected to a live room.";
      collabPeers.append(msg);
      return;
    }
    for (const peer of st.peers) {
      const chip = document.createElement("span");
      chip.className = "af-peer-chip";
      const dot = document.createElement("span");
      dot.className = "af-peer-dot";
      dot.style.background = peer.color;
      const lbl = document.createElement("span");
      lbl.textContent = peer.name;
      chip.append(dot, lbl);
      collabPeers.append(chip);
    }
  }

  joinBtn.onclick = () => {
    bridge.connectCollab(roomInput.value.trim() || "studio-default", nameInput.value.trim() || "Artist");
    setTimeout(refresh, 250);
  };
  leaveBtn.onclick = () => {
    bridge.disconnectCollab();
    refresh();
  };

  return {
    open: () => {
      refresh();
      collabDialog.open();
    },
    refresh,
  };
}
