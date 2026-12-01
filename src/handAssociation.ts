// Keeps each visible hand attached to its gestures and model as detector results move or change order.
import type { TrackedHand } from "./hooks/useHandTracking";

// Supplies the continuity information used to preserve gestures and model placement across observations.
export type AssociatedHand = TrackedHand & {
  // Restarts movement history and pose smoothing for a new or returning hand.
  discontinuity: boolean;
  // Rebases a held book tilt when its hand returns after a tracking gap.
  reacquired: boolean;
  // Requires an open hand before a newly assigned hand can start a pinch.
  requiresRelease: boolean;
  // Keeps the model visible while pausing gestures whose hand ownership is uncertain.
  associationAmbiguous?: boolean;
};

type Point = { x: number; y: number };
type Feature = { point: Point; scale: number; handedness: TrackedHand["handedness"] };
type Track = {
  id: string;
  point: Point;
  velocity: Point;
  scale: number;
  lastSeen: number;
  handedness: TrackedHand["handedness"];
  suspended: boolean;
};

const RETAIN_MS = 450;
const MAX_MATCH_COST = 0.42;
let nextAssociationId = 1;

// Matches observations to the same hands across movement, overlap and brief tracking loss.
export class HandAssociation {
  private tracks: Track[] = [];
  private hasObserved = false;

  // Forgets currently tracked hands when the camera stops or restarts.
  reset(): void {
    this.tracks = [];
  }

  // Assigns stable identities to current observations and marks continuity for gesture and pose updates.
  update(rawHands: TrackedHand[], timeMs: number, aspect: number): AssociatedHand[] {
    // Discard expired identities and build comparable image measurements for the current hands.
    const validHands = rawHands.filter((hand) => this.isValid(hand));
    const hands = validHands.slice(0, 2);
    const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
    this.tracks = this.tracks.filter((track) => timeMs - track.lastSeen <= RETAIN_MS);
    const features = hands.map((hand) => this.feature(hand, safeAspect));
    const hadPriorObservations = this.hasObserved;
    if (features.length) this.hasObserved = true;
    if (this.isAmbiguous(features, timeMs))
      return this.ambiguousObservations(hands, features, timeMs);

    const matches = this.assign(features, timeMs);
    // An unmatched track is suspended even when another hand remains visible.
    for (let ti = 0; ti < this.tracks.length; ti++) {
      if (matches[ti] === undefined || matches[ti] < 0) this.tracks[ti].suspended = true;
    }
    // Update retained identities and estimate their motion for the next association.
    const used = new Set<number>();
    const output: AssociatedHand[] = [];
    let matchedTrackCount = 0;
    for (let ti = 0; ti < this.tracks.length; ti++) {
      const hi = matches[ti];
      if (hi === undefined || hi < 0) continue;
      const track = this.tracks[ti];
      const hand = hands[hi];
      const feature = features[hi];
      used.add(hi);
      matchedTrackCount++;
      const elapsed = Math.max(1, timeMs - track.lastSeen);
      const reacquired = track.suspended || elapsed > 120;
      const vx = (feature.point.x - track.point.x) / elapsed;
      const vy = (feature.point.y - track.point.y) / elapsed;
      track.velocity = {
        x: track.velocity.x * 0.35 + vx * 0.65,
        y: track.velocity.y * 0.35 + vy * 0.65,
      };
      track.point = feature.point;
      track.scale = feature.scale;
      track.lastSeen = timeMs;
      track.suspended = false;
      output.push({
        ...hand,
        id: track.id,
        handedness: track.handedness,
        discontinuity: reacquired,
        reacquired,
        requiresRelease: false,
        associationAmbiguous: false,
      });
    }

    // Assign fresh identities to observations that could not be matched to a retained hand.
    for (let hi = 0; hi < hands.length; hi++) {
      if (used.has(hi)) continue;
      // A full tracker never evicts a still-retained identity to accommodate a third hand.
      if (this.tracks.length >= 2) continue;
      const hand = hands[hi];
      const feature = features[hi];
      const track: Track = {
        id: `hand-${nextAssociationId++}`,
        point: feature.point,
        velocity: { x: 0, y: 0 },
        scale: feature.scale,
        lastSeen: timeMs,
        handedness: hand.handedness,
        suspended: false,
      };
      this.tracks.push(track);
      const requiresRelease = hadPriorObservations && matchedTrackCount === 0;
      output.push({
        ...hand,
        id: track.id,
        handedness: track.handedness,
        discontinuity: true,
        reacquired: false,
        requiresRelease,
        associationAmbiguous: false,
      });
    }
    return output;
  }

  // Accept observations with enough usable image joints to locate the wrist or palm.
  private isValid(hand: TrackedHand): boolean {
    return (
      (hand.handedness === "Left" || hand.handedness === "Right") &&
      Array.isArray(hand.landmarks) &&
      hand.landmarks.length >= 21 &&
      hand.landmarks.filter((point) => Number.isFinite(point?.x) && Number.isFinite(point?.y))
        .length >= 6 &&
      [5, 9, 13, 17].filter(
        (i) => Number.isFinite(hand.landmarks[i]?.x) && Number.isFinite(hand.landmarks[i]?.y),
      ).length >= 2
    );
  }

  // Summarize hand location and size for matching, using the palm when the wrist is unavailable.
  private feature(hand: TrackedHand, aspect: number): Feature {
    const points = hand.landmarks;
    const knuckles = [5, 9, 13, 17]
      .map((i) => points[i])
      .filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y));
    const palm = {
      x: knuckles.reduce((sum, p) => sum + p.x, 0) / knuckles.length,
      y: knuckles.reduce((sum, p) => sum + p.y, 0) / knuckles.length,
    };
    const wrist = Number.isFinite(points[0]?.x) && Number.isFinite(points[0]?.y) ? points[0] : palm;
    const point = {
      x: (wrist.x * 0.65 + palm.x * 0.35) * aspect,
      y: wrist.y * 0.65 + palm.y * 0.35,
    };
    const width =
      points[5] && points[17]
        ? Math.hypot((points[5].x - points[17].x) * aspect, points[5].y - points[17].y)
        : 0;
    const scale = Math.max(
      Math.hypot((palm.x - wrist.x) * aspect, palm.y - wrist.y),
      width,
      Number.EPSILON,
    );
    return { point, scale, handedness: hand.handedness };
  }

  // Score a candidate against predicted position, apparent size and the retained hand label.
  private cost(track: Track, feature: Feature, timeMs: number): number {
    const dt = Math.max(0, Math.min(250, timeMs - track.lastSeen));
    const predicted = {
      x: track.point.x + track.velocity.x * dt,
      y: track.point.y + track.velocity.y * dt,
    };
    const distance = Math.hypot(feature.point.x - predicted.x, feature.point.y - predicted.y);
    const scaleChange = Math.abs(Math.log(feature.scale / track.scale));
    const scaleCost = Math.min(0.18, scaleChange * 0.12);
    // Use handedness to resolve nearby matches while giving motion the stronger vote.
    const handednessHint = distance < 0.06 && feature.handedness !== track.handedness ? 0.001 : 0;
    return distance + scaleCost + handednessHint;
  }

  // Identify crossings where the available measurements cannot distinguish the retained hands.
  private isAmbiguous(features: Feature[], timeMs: number): boolean {
    if (this.tracks.length !== 2) return false;
    if (features.length === 1) {
      const a = this.cost(this.tracks[0], features[0], timeMs);
      const b = this.cost(this.tracks[1], features[0], timeMs);
      const labelMatches = this.tracks.filter(
        (track) => track.handedness === features[0].handedness,
      ).length;
      return labelMatches !== 1 && Math.max(a, b) <= MAX_MATCH_COST && Math.abs(a - b) < 0.005;
    }
    if (features.length !== 2) return false;
    const a =
      this.cost(this.tracks[0], features[0], timeMs) +
      this.cost(this.tracks[1], features[1], timeMs);
    const b =
      this.cost(this.tracks[0], features[1], timeMs) +
      this.cost(this.tracks[1], features[0], timeMs);
    // Distinct hand labels resolve close observations during book closure.
    const distinctLabels =
      features[0].handedness !== features[1].handedness &&
      this.tracks[0].handedness !== this.tracks[1].handedness;
    return !distinctLabels && Math.abs(a - b) < 0.002;
  }

  // Keep models attached to their likely observations while suspending gestures during an ambiguous crossing.
  private ambiguousObservations(
    hands: TrackedHand[],
    features: Feature[],
    timeMs: number,
  ): AssociatedHand[] {
    const matches = this.assign(features, timeMs);
    const output: AssociatedHand[] = [];
    for (let trackIndex = 0; trackIndex < matches.length; trackIndex++) {
      const handIndex = matches[trackIndex];
      const track = this.tracks[trackIndex];
      if (!track || handIndex < 0 || !hands[handIndex]) continue;
      const reacquired = timeMs - track.lastSeen > 120;
      track.lastSeen = timeMs;
      track.point = features[handIndex].point;
      track.velocity.x *= 0.5;
      track.velocity.y *= 0.5;
      track.suspended = false;
      output.push({
        ...hands[handIndex],
        id: track.id,
        handedness: track.handedness,
        discontinuity: reacquired,
        reacquired,
        requiresRelease: false,
        associationAmbiguous: true,
      });
    }
    return output;
  }

  // Match up to two observations to retained tracks, returning a detector index or -1 for each track.
  private assign(features: Feature[], timeMs: number): number[] {
    if (!this.tracks.length) return [];
    if (this.tracks.length === 1) {
      const track = this.tracks[0];
      if (!features.length) return [-1];
      const costs = features.map((feature) => this.cost(track, feature, timeMs));
      let best = costs.indexOf(Math.min(...costs));
      if (costs[best] > MAX_MATCH_COST) best = -1;
      return [best];
    }
    if (features.length === 0) return [-1, -1];
    if (features.length === 1) {
      const a = this.cost(this.tracks[0], features[0], timeMs);
      const b = this.cost(this.tracks[1], features[0], timeMs);
      return [a <= b && a <= MAX_MATCH_COST ? 0 : -1, b < a && b <= MAX_MATCH_COST ? 0 : -1];
    }
    // Compare both possible pairings, then retain individual matches when a full pairing is impossible.
    const c00 = this.cost(this.tracks[0], features[0], timeMs);
    const c01 = this.cost(this.tracks[0], features[1], timeMs);
    const c10 = this.cost(this.tracks[1], features[0], timeMs);
    const c11 = this.cost(this.tracks[1], features[1], timeMs);
    const direct = c00 + c11;
    const swapped = c01 + c10;
    const directValid = c00 <= MAX_MATCH_COST && c11 <= MAX_MATCH_COST;
    const swappedValid = c01 <= MAX_MATCH_COST && c10 <= MAX_MATCH_COST;
    if (!directValid && !swappedValid) {
      const edges = [
        [c00, 0, 0],
        [c01, 0, 1],
        [c10, 1, 0],
        [c11, 1, 1],
      ]
        .filter(([cost]) => cost <= MAX_MATCH_COST)
        .sort((a, b) => a[0] - b[0]);
      const result = [-1, -1];
      const usedHands = new Set<number>();
      for (const [, trackIndex, handIndex] of edges) {
        if (result[trackIndex] < 0 && !usedHands.has(handIndex)) {
          result[trackIndex] = handIndex;
          usedHands.add(handIndex);
        }
      }
      return result;
    }
    if (directValid && !swappedValid) return [0, 1];
    if (swappedValid && !directValid) return [1, 0];
    return direct <= swapped ? [0, 1] : [1, 0];
  }
}
