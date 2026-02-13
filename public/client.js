const socket = io();

// --- Config ---
const CONFIG = {
    teams: {
        ARCHMOTHER: { color: "#2962ff", prefix: "arch" },
        HIDDENKING: { color: "#ff9100", prefix: "hidden" }
    },
    mapSrc: 'map.jpg',
    heroPath: '/heroes/hero_cards/',
    baseWidth: 1920,
    baseHeight: 1080
};

// --- State ---
let state = {
    tool: 'brush',
    brushSize: 5,
    color: '#ffffff',
    markerScale: 1.0,
    isDrawing: false,
    heroList: [] // Stores loaded hero names
};

// --- Konva Setup ---
const container = document.getElementById('canvas-container');
const stage = new Konva.Stage({
    container: 'canvas-container',
    width: container.offsetWidth,
    height: container.offsetHeight,
});

const mapLayer = new Konva.Layer();
const drawLayer = new Konva.Layer();
const markerLayer = new Konva.Layer();

stage.add(mapLayer);
stage.add(drawLayer);
stage.add(markerLayer);

// Map Loading
const mapImg = new Image();
mapImg.src = CONFIG.mapSrc;
mapImg.onload = () => {
    const mapNode = new Konva.Image({
        image: mapImg, width: CONFIG.baseWidth, height: CONFIG.baseHeight, listening: false
    });
    mapLayer.add(mapNode);
    fitStageToScreen();
};
window.addEventListener('resize', fitStageToScreen);

function fitStageToScreen() {
    const scale = container.offsetWidth / CONFIG.baseWidth;
    stage.width(container.offsetWidth);
    stage.height(container.offsetHeight);
    stage.scale({ x: scale, y: scale });
    stage.batchDraw();
}

function getRelativePointer() {
    const p = stage.getPointerPosition();
    const s = stage.scaleX();
    return { x: p.x / s, y: p.y / s };
}

// --- UI Logic: Slots & Dropdowns ---

// 1. Fetch Heroes & Init Slots
fetch('/api/heroes')
    .then(r => r.json())
    .then(heroes => {
        state.heroList = heroes.sort();
        initSlots('slots-archmother', 'arch', 6);
        initSlots('slots-hiddenking', 'hidden', 6);
    });

function initSlots(containerId, prefix, count) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';

    for (let i = 0; i < count; i++) {
        const slotId = `${prefix}-${i}`;
        
        const row = document.createElement('div');
        row.className = 'slot-row';
        row.innerHTML = `
            <span class="slot-label">${i+1}</span>
            <select id="sel-${slotId}" class="hero-select" onchange="onSlotChange('${slotId}', '${prefix}')">
                <option value="">(None)</option>
                ${state.heroList.map(h => `<option value="${h}">${h}</option>`).join('')}
            </select>
            <button id="vis-${slotId}" class="vis-btn active" onclick="toggleVisibility('${slotId}')">
                <i class="fas fa-eye"></i>
            </button>
        `;
        container.appendChild(row);
    }
}

// 2. Handle Dropdown Change
window.onSlotChange = (slotId, prefix) => {
    const select = document.getElementById(`sel-${slotId}`);
    const heroName = select.value;
    const teamKey = prefix === 'arch' ? 'ARCHMOTHER' : 'HIDDENKING';
    
    // Get current markers
    let list = getMarkerList();
    
    // Remove existing marker for this specific slot if it exists
    list = list.filter(m => m.id !== slotId);

    if (heroName) {
        // Add new marker
        list.push({
            id: slotId, // Fixed ID per slot!
            x: CONFIG.baseWidth / 2, 
            y: CONFIG.baseHeight / 2,
            hero: heroName, 
            teamKey: teamKey, 
            teamColor: CONFIG.teams[teamKey].color,
            visible: true
        });
    }

    socket.emit('update_markers', list);
};

// 3. Handle Visibility Toggle
window.toggleVisibility = (slotId) => {
    let list = getMarkerList();
    const marker = list.find(m => m.id === slotId);
    
    if (marker) {
        marker.visible = !marker.visible;
        socket.emit('update_markers', list);
    }
};


// --- Sync Logic ---

socket.on('update_markers', (serverMarkers) => {
    rebuildMarkers(serverMarkers);
    syncUI(serverMarkers);
});

function syncUI(markers) {
    // We must loop through all 12 slots and update UI to match server state
    ['arch', 'hidden'].forEach(prefix => {
        for(let i=0; i<6; i++) {
            const slotId = `${prefix}-${i}`;
            const marker = markers.find(m => m.id === slotId);
            const select = document.getElementById(`sel-${slotId}`);
            const visBtn = document.getElementById(`vis-${slotId}`);
            
            if (!select) continue; // Not loaded yet

            // Update Dropdown
            if (marker) {
                if (select.value !== marker.hero) select.value = marker.hero;
            } else {
                select.value = "";
            }

            // Update Eye Icon
            if (marker && marker.visible !== false) { // Default true
                visBtn.className = "vis-btn active";
                visBtn.innerHTML = '<i class="fas fa-eye"></i>';
            } else {
                visBtn.className = "vis-btn";
                visBtn.innerHTML = '<i class="fas fa-eye-slash"></i>';
            }
        }
    });
}

function rebuildMarkers(serverMarkers) {
    const existingIds = new Set(markerLayer.getChildren().map(n => n.id()));
    const newIds = new Set(serverMarkers.map(m => m.id));
    markerLayer.getChildren().forEach(n => { if (!newIds.has(n.id())) n.destroy(); });

    serverMarkers.forEach(m => {
        let group = markerLayer.findOne('#' + m.id);
        
        // Handle Visibility
        const isVisible = (m.visible !== false);

        if (!group) {
            group = new Konva.Group({ 
                x: m.x, y: m.y, draggable: true, id: m.id, name: 'marker',
                scaleX: state.markerScale, scaleY: state.markerScale,
                visible: isVisible
            });
            group.setAttr('hero', m.hero); group.setAttr('teamKey', m.teamKey); group.setAttr('teamColor', m.teamColor);

            group.add(new Konva.Circle({ radius: 25, fill: '#333' }));
            group.add(new Konva.Circle({ radius: 28, stroke: m.teamColor, strokeWidth: 3 }));
            
            const imgObj = new Image();
            imgObj.src = `${CONFIG.heroPath}${m.hero}_card.png`;
            imgObj.onload = () => {
                group.add(new Konva.Circle({
                    radius: 18, 
                    fillPatternImage: imgObj,
                    fillPatternScale: { x: 36/imgObj.width, y: 36/imgObj.height }
                }));
                group.getChildren()[1].moveToTop(); // Border top
            };

            group.on('dragend', () => socket.emit('update_markers', getMarkerList()));
            markerLayer.add(group);
        } else {
            group.to({ x: m.x, y: m.y, duration: 0.1 });
            group.visible(isVisible);
        }
    });
}

function getMarkerList() {
    return markerLayer.getChildren().map(g => ({
        id: g.id(), x: g.x(), y: g.y(),
        hero: g.getAttr('hero'), teamKey: g.getAttr('teamKey'), teamColor: g.getAttr('teamColor'),
        visible: g.visible()
    }));
}


// --- Standard Tools ---

window.setTool = (toolName) => {
    state.tool = toolName;
    document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(`tool-${toolName}`).classList.add('active');
    stage.container().style.cursor = (toolName === 'brush' || toolName === 'eraser') ? 'crosshair' : 'default';
};

window.toggleAccordion = (panelId) => {
    const panel = document.getElementById(`panel-${panelId}`);
    const btn = document.querySelector(`button[onclick="toggleAccordion('${panelId}')"]`);
    const isOpen = panel.style.display === 'block';
    
    document.querySelectorAll('.panel').forEach(p => p.style.display = 'none');
    document.querySelectorAll('.accordion').forEach(a => a.classList.remove('active'));
    
    if(!isOpen) { panel.style.display = 'block'; btn.classList.add('active'); }
};

window.setColor = (hex) => {
    state.color = hex;
    document.querySelectorAll('.swatch').forEach(el => el.classList.remove('active'));
};
document.getElementById('color-picker').oninput = (e) => state.color = e.target.value;
document.getElementById('brush-size').oninput = (e) => {
    state.brushSize = parseInt(e.target.value);
    document.getElementById('brush-val').innerText = state.brushSize + 'px';
};
document.getElementById('marker-scale').oninput = (e) => {
    state.markerScale = parseFloat(e.target.value);
    markerLayer.getChildren().forEach(g => g.scale({x: state.markerScale, y: state.markerScale}));
    markerLayer.batchDraw();
};
window.clearBoard = () => socket.emit('clear_board');


// --- Drawing Logic (Eraser Fixed) ---

let activeShape = null;
let startPos = null;

stage.on('mousedown touchstart', (e) => {
    if (state.tool === 'eraser') return; // Eraser handles Clicks
    if (e.evt.button !== 0) return; // Only Left Click
    if (e.target.findAncestor('.marker')) return;

    state.isDrawing = true;
    startPos = getRelativePointer();
    const id = Math.random().toString(36).substr(2, 9);
    
    const props = {
        id: id, stroke: state.color, strokeWidth: state.brushSize,
        listening: true, // IMPORTANT: Allows the line to be clicked
        hitStrokeWidth: 20 // IMPORTANT: Makes thin lines clickable
    };

    if (state.tool === 'brush') activeShape = new Konva.Line({ ...props, points: [startPos.x, startPos.y], lineCap: 'round', lineJoin: 'round' });
    else if (state.tool === 'rect') activeShape = new Konva.Rect({ ...props, x: startPos.x, y: startPos.y, width: 0, height: 0 });
    else if (state.tool === 'circle') activeShape = new Konva.Circle({ ...props, x: startPos.x, y: startPos.y, radius: 0 });
    
    if (activeShape) drawLayer.add(activeShape);
});

stage.on('mousemove touchmove', () => {
    if (!state.isDrawing || !activeShape) return;
    const pos = getRelativePointer();
    
    if (state.tool === 'brush') activeShape.points(activeShape.points().concat([pos.x, pos.y]));
    else if (state.tool === 'rect') { activeShape.width(pos.x - startPos.x); activeShape.height(pos.y - startPos.y); }
    else if (state.tool === 'circle') {
        const dx = pos.x - startPos.x, dy = pos.y - startPos.y;
        activeShape.radius(Math.sqrt(dx*dx + dy*dy));
    }
});

stage.on('mouseup touchend', () => {
    if (state.isDrawing && activeShape) {
        state.isDrawing = false;
        const d = { 
            id: activeShape.id(), type: state.tool, color: activeShape.stroke(), strokeWidth: activeShape.strokeWidth() 
        };
        if (state.tool === 'brush') d.points = activeShape.points();
        else if (state.tool === 'rect') { d.x = activeShape.x(); d.y = activeShape.y(); d.w = activeShape.width(); d.h = activeShape.height(); }
        else if (state.tool === 'circle') { d.x = activeShape.x(); d.y = activeShape.y(); d.r = activeShape.radius(); }
        socket.emit('new_drawing', d);
        activeShape = null;
    }
});

// Click to Erase
stage.on('click tap', (e) => {
    if (state.tool !== 'eraser') return;

    const target = e.target;
    const group = target.findAncestor('.marker');
    
    // Erase Marker (Reset Dropdown)
    if (group) {
        let list = getMarkerList();
        // Just remove this marker from the list, the UI sync will reset dropdown to "None"
        list = list.filter(m => m.id !== group.id());
        socket.emit('update_markers', list);
    } 
    // Erase Line/Shape
    else if (target.id()) {
        socket.emit('delete_drawing', target.id());
    }
});

// Sync Drawings
socket.on('init_state', s => { 
    drawLayer.destroyChildren(); 
    s.drawings.forEach(drawRemoteShape);
    rebuildMarkers(s.markers);
    syncUI(s.markers);
});
socket.on('new_drawing', drawRemoteShape);
socket.on('delete_drawing', id => { const n = drawLayer.findOne('#'+id); if(n) n.destroy(); });
socket.on('clear_board', () => { 
    drawLayer.destroyChildren(); 
    markerLayer.destroyChildren();
    // Reset all dropdowns
    document.querySelectorAll('.hero-select').forEach(s => s.value = "");
    document.querySelectorAll('.vis-btn').forEach(b => {
        b.className = "vis-btn active"; 
        b.innerHTML = '<i class="fas fa-eye"></i>';
    });
});

function drawRemoteShape(d) {
    const opts = { id: d.id, stroke: d.color, strokeWidth: d.strokeWidth, listening: true, hitStrokeWidth: 20 };
    let s;
    if (d.type === 'brush') s = new Konva.Line({ ...opts, points: d.points, lineCap: 'round', lineJoin: 'round' });
    else if (d.type === 'rect') s = new Konva.Rect({ ...opts, x: d.x, y: d.y, width: d.w, height: d.h });
    else if (d.type === 'circle') s = new Konva.Circle({ ...opts, x: d.x, y: d.y, radius: d.r });
    if(s) drawLayer.add(s);
}