import * as THREE from 'three';
import { MAP_SIZE, TILE_SIZE } from '../core/constants';

const HALF_MAP = (MAP_SIZE * TILE_SIZE) * 0.5;

const MIN_DISTANCE = 12;
const MAX_DISTANCE = 150;
const MIN_PITCH = 0.28; // ~16 deg above horizon, prevents flipping
const MAX_PITCH = 1.38; // ~79 deg, prevents gimbal flip overhead
const DAMPING_RATE = 10;
const PAN_SPEED = 55;
const KEY_ROTATE_SPEED = 1.8;
const EDGE_MARGIN_PX = 14;
const EDGE_PAN_SPEED = 42;

export class RTSCameraController {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly domElement: HTMLElement;

  // Target state (where the camera is heading)
  private readonly targetFocus = new THREE.Vector3(0, 0, 0);
  private targetDistance = 105;
  private targetYaw = 0; // radians around Y
  private targetPitch = 0.68; // radians above XZ plane

  // Current smoothed state
  private readonly currentFocus = new THREE.Vector3(0, 0, 0);
  private currentDistance = 105;
  private currentYaw = 0;
  private currentPitch = 0.68;

  // Input state
  private readonly keysDown = new Set<string>();
  private isRightDragging = false;
  private isPanDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerClientX = -1;
  private pointerClientY = -1;
  private pointerInside = false;

  // Touch state
  private readonly activeTouches = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;
  private lastTouchAngle = 0;

  // Reusable scratch vectors (zero per-frame allocations)
  private readonly forwardXZ = new THREE.Vector3();
  private readonly rightXZ = new THREE.Vector3();

  // Bound listeners
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onWheelBound: (e: WheelEvent) => void;
  private readonly onMouseDownBound: (e: MouseEvent) => void;
  private readonly onMouseMoveBound: (e: MouseEvent) => void;
  private readonly onMouseUpBound: (e: MouseEvent) => void;
  private readonly onMouseLeaveBound: () => void;
  private readonly onContextMenuBound: (e: MouseEvent) => void;
  private readonly onTouchStartBound: (e: TouchEvent) => void;
  private readonly onTouchMoveBound: (e: TouchEvent) => void;
  private readonly onTouchEndBound: (e: TouchEvent) => void;
  private readonly onBlurBound: () => void;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.domElement = domElement;

    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onWheelBound = (e) => this.handleWheel(e);
    this.onMouseDownBound = (e) => this.handleMouseDown(e);
    this.onMouseMoveBound = (e) => this.handleMouseMove(e);
    this.onMouseUpBound = (e) => this.handleMouseUp(e);
    this.onMouseLeaveBound = () => {
      this.pointerInside = false;
    };
    this.onContextMenuBound = (e) => e.preventDefault();
    this.onTouchStartBound = (e) => this.handleTouchStart(e);
    this.onTouchMoveBound = (e) => this.handleTouchMove(e);
    this.onTouchEndBound = (e) => this.handleTouchEnd(e);
    this.onBlurBound = () => {
      this.keysDown.clear();
      this.isRightDragging = false;
      this.isPanDragging = false;
      this.pointerInside = false;
      this.activeTouches.clear();
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
    domElement.addEventListener('wheel', this.onWheelBound, { passive: false });
    domElement.addEventListener('mousedown', this.onMouseDownBound);
    window.addEventListener('mousemove', this.onMouseMoveBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    domElement.addEventListener('mouseleave', this.onMouseLeaveBound);
    domElement.addEventListener('contextmenu', this.onContextMenuBound);
    domElement.addEventListener('touchstart', this.onTouchStartBound, { passive: false });
    domElement.addEventListener('touchmove', this.onTouchMoveBound, { passive: false });
    domElement.addEventListener('touchend', this.onTouchEndBound);
    domElement.addEventListener('touchcancel', this.onTouchEndBound);

    this.applyCameraTransform();
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
      return;
    }
    this.keysDown.add(e.code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keysDown.delete(e.code);
  }

  private handleWheel(e: WheelEvent): void {
    e.preventDefault();
    const zoomFactor = 1 + Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY) * 0.0012, 0.25);
    this.targetDistance = THREE.MathUtils.clamp(
      this.targetDistance * zoomFactor,
      MIN_DISTANCE,
      MAX_DISTANCE,
    );
  }

  private handleMouseDown(e: MouseEvent): void {
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    if (e.button === 2) {
      this.isRightDragging = true;
    } else if (e.button === 1) {
      e.preventDefault();
      this.isPanDragging = true;
    }
  }

  private handleMouseMove(e: MouseEvent): void {
    this.pointerClientX = e.clientX;
    this.pointerClientY = e.clientY;
    this.pointerInside = true;

    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    if (this.isRightDragging) {
      this.targetYaw -= dx * 0.0055;
      this.targetPitch = THREE.MathUtils.clamp(
        this.targetPitch + dy * 0.0055,
        MIN_PITCH,
        MAX_PITCH,
      );
    } else if (this.isPanDragging) {
      this.panByScreenDelta(dx, dy);
    }
  }

  private handleMouseUp(e: MouseEvent): void {
    if (e.button === 2) {
      this.isRightDragging = false;
    } else if (e.button === 1) {
      this.isPanDragging = false;
    }
  }

  private handleTouchStart(e: TouchEvent): void {
    if (e.touches.length > 0) {
      e.preventDefault();
    }
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (!t) continue;
      this.activeTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
    }
    this.syncTwoFingerBaseline();
  }

  private handleTouchMove(e: TouchEvent): void {
    if (e.touches.length === 0) return;
    e.preventDefault();

    if (this.activeTouches.size === 1 && e.touches.length === 1) {
      const t = e.touches[0];
      if (!t) return;
      const prev = this.activeTouches.get(t.identifier);
      if (prev) {
        const dx = t.clientX - prev.x;
        const dy = t.clientY - prev.y;
        this.panByScreenDelta(dx, dy);
        prev.x = t.clientX;
        prev.y = t.clientY;
      }
      return;
    }

    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (!t) continue;
      const entry = this.activeTouches.get(t.identifier);
      if (entry) {
        entry.x = t.clientX;
        entry.y = t.clientY;
      }
    }

    if (this.activeTouches.size >= 2) {
      const iter = this.activeTouches.values();
      const a = iter.next().value;
      const b = iter.next().value;
      if (a && b) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);

        if (this.lastPinchDist > 0 && dist > 0) {
          const ratio = this.lastPinchDist / dist;
          this.targetDistance = THREE.MathUtils.clamp(
            this.targetDistance * ratio,
            MIN_DISTANCE,
            MAX_DISTANCE,
          );
        }

        let deltaAngle = angle - this.lastTouchAngle;
        if (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
        if (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
        this.targetYaw -= deltaAngle;

        this.lastPinchDist = dist;
        this.lastTouchAngle = angle;
      }
    }
  }

  private handleTouchEnd(e: TouchEvent): void {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (!t) continue;
      this.activeTouches.delete(t.identifier);
    }
    this.syncTwoFingerBaseline();
  }

  private syncTwoFingerBaseline(): void {
    if (this.activeTouches.size >= 2) {
      const iter = this.activeTouches.values();
      const a = iter.next().value;
      const b = iter.next().value;
      if (a && b) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        this.lastPinchDist = Math.hypot(dx, dy);
        this.lastTouchAngle = Math.atan2(dy, dx);
        return;
      }
    }
    this.lastPinchDist = 0;
    this.lastTouchAngle = 0;
  }

  private panByScreenDelta(dx: number, dy: number): void {
    const scale = this.currentDistance * 0.0014;
    this.updateBasisVectors(this.targetYaw);
    this.targetFocus.addScaledVector(this.rightXZ, -dx * scale);
    this.targetFocus.addScaledVector(this.forwardXZ, dy * scale);
    this.clampFocus();
  }

  private updateBasisVectors(yaw: number): void {
    // Camera looks from (+sin(yaw), +sin(pitch), +cos(yaw)) toward focus
    this.forwardXZ.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.rightXZ.set(Math.cos(yaw), 0, -Math.sin(yaw));
  }

  private clampFocus(): void {
    this.targetFocus.x = THREE.MathUtils.clamp(this.targetFocus.x, -HALF_MAP, HALF_MAP);
    this.targetFocus.z = THREE.MathUtils.clamp(this.targetFocus.z, -HALF_MAP, HALF_MAP);
  }

  public update(dt: number): void {
    const clampedDt = Math.min(dt, 0.1);

    // Keyboard rotation (Q/E)
    if (this.keysDown.has('KeyQ')) {
      this.targetYaw += KEY_ROTATE_SPEED * clampedDt;
    }
    if (this.keysDown.has('KeyE')) {
      this.targetYaw -= KEY_ROTATE_SPEED * clampedDt;
    }

    // Keyboard pan (WASD / Arrow keys)
    let panX = 0;
    let panZ = 0;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) panZ += 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) panZ -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) panX += 1;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) panX -= 1;

    // Screen-edge pan when pointer is near viewport edges
    let edgeX = 0;
    let edgeZ = 0;
    if (this.pointerInside && !this.isRightDragging && !this.isPanDragging) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (this.pointerClientX >= 0 && this.pointerClientX <= EDGE_MARGIN_PX) edgeX -= 1;
      else if (this.pointerClientX >= w - EDGE_MARGIN_PX) edgeX += 1;
      if (this.pointerClientY >= 0 && this.pointerClientY <= EDGE_MARGIN_PX) edgeZ += 1;
      else if (this.pointerClientY >= h - EDGE_MARGIN_PX) edgeZ -= 1;
    }

    if (panX !== 0 || panZ !== 0 || edgeX !== 0 || edgeZ !== 0) {
      this.updateBasisVectors(this.targetYaw);
      const zoomSpeedScale = this.currentDistance / 60;

      if (panX !== 0 || panZ !== 0) {
        const len = Math.hypot(panX, panZ);
        const speed = PAN_SPEED * zoomSpeedScale * clampedDt;
        this.targetFocus.addScaledVector(this.rightXZ, (panX / len) * speed);
        this.targetFocus.addScaledVector(this.forwardXZ, (panZ / len) * speed);
      }

      if (edgeX !== 0 || edgeZ !== 0) {
        const len = Math.hypot(edgeX, edgeZ);
        const speed = EDGE_PAN_SPEED * zoomSpeedScale * clampedDt;
        this.targetFocus.addScaledVector(this.rightXZ, (edgeX / len) * speed);
        this.targetFocus.addScaledVector(this.forwardXZ, (edgeZ / len) * speed);
      }

      this.clampFocus();
    }

    // Exponential frame-rate independent damping
    const alpha = 1 - Math.exp(-DAMPING_RATE * clampedDt);
    this.currentFocus.lerp(this.targetFocus, alpha);
    this.currentDistance = THREE.MathUtils.lerp(this.currentDistance, this.targetDistance, alpha);
    this.currentYaw = THREE.MathUtils.lerp(this.currentYaw, this.targetYaw, alpha);
    this.currentPitch = THREE.MathUtils.lerp(this.currentPitch, this.targetPitch, alpha);

    this.applyCameraTransform();
  }

  private applyCameraTransform(): void {
    const horizDist = this.currentDistance * Math.cos(this.currentPitch);
    const vertDist = this.currentDistance * Math.sin(this.currentPitch);

    this.camera.position.set(
      this.currentFocus.x + Math.sin(this.currentYaw) * horizDist,
      this.currentFocus.y + vertDist,
      this.currentFocus.z + Math.cos(this.currentYaw) * horizDist,
    );
    this.camera.lookAt(this.currentFocus);
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    this.domElement.removeEventListener('wheel', this.onWheelBound);
    this.domElement.removeEventListener('mousedown', this.onMouseDownBound);
    window.removeEventListener('mousemove', this.onMouseMoveBound);
    window.removeEventListener('mouseup', this.onMouseUpBound);
    this.domElement.removeEventListener('mouseleave', this.onMouseLeaveBound);
    this.domElement.removeEventListener('contextmenu', this.onContextMenuBound);
    this.domElement.removeEventListener('touchstart', this.onTouchStartBound);
    this.domElement.removeEventListener('touchmove', this.onTouchMoveBound);
    this.domElement.removeEventListener('touchend', this.onTouchEndBound);
    this.domElement.removeEventListener('touchcancel', this.onTouchEndBound);
  }
}
