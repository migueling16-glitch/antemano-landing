// Barril de componentes compartidos. Importe desde aquí: import { Button, Card, ... } from '../ui/index.js';
export { cx } from './cx.js';
export { Icon, ICON_NAMES } from './Icon.js';
export { Button, IconButton } from './Button.js';
export { Card, CardHeader, Section, Stat } from './Card.js';
export { Badge, LeadStatusBadge, AppointmentStatusBadge, TierBadge, RouteBadge, SegmentBadge, ChannelBadge, ScoreRing } from './Badge.js';
export { Field, Input, Select, Textarea, Toggle, Checkbox, TextField, SelectField, TextareaField, NumberStepper } from './Field.js';
export { Chip, ChoiceGroup, Segmented } from './Choice.js';
export { Progress, Stepper } from './Progress.js';
export { Modal, Sheet, ConfirmDialog, Portal } from './Modal.js';
export { Tabs, tabPanelProps } from './Tabs.js';
export { EmptyState, UnderConstruction } from './EmptyState.js';
export { Avatar } from './Avatar.js';
export { PhoneFrame, WaBubble, WaListButton, WaListSheet, WaTyping, WaSystem } from './PhoneFrame.js';
export { toast, dismissToast, ToastHost } from './Toast.js';
export { getThemePref, setThemePref, applyTheme, resolvedTheme, useTheme, ThemeToggle } from './theme.js';
export { DemoPill } from './DemoPill.js';
// DISENO.md §9.2: movimiento, ficha y estados del dato, marcadores de foto, marca y utilidades de DOM.
// Las piezas del flujo (StepTransition, ProgressRule, ConfirmMark, Underline, animateOnce) NO pasan por este barril:
// se importan de './motion-flow.js' para que la landing no las descargue (DISENO.md §3.2 y §7).
export {
  M, motionMode, useMotionMode, getMotionPref, setMotionPref, applyMotion, onMotionModeChange, MotionToggle,
  Reveal, useTrack, useInView, useStickyCta, useScrolledPast,
  ReadingThread, PathLine, NumberSwap,
} from './motion.js';
export { Ficha, FichaRow, DataChip } from './Ficha.js';
export { Ph } from './Placeholder.js';
export { BrandArch } from './Brand.js';
export { ensureStylesheet, stylesReady, releaseStaticHero, isLandingHash, hasStaticHero } from './dom.js';
export * from './format.js';
