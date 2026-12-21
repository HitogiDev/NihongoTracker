import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Flag, FolderOpen, GitBranch, Map as MapIcon, Save } from 'lucide-react';
import type { IVnGuideStep } from '../../types';

interface VnGuideStepProps {
  step: IVnGuideStep;
  checked: boolean;
  onToggle: (stepId: string, checked: boolean) => void;
}

/** One line of a guide: a step with a checkbox, or a mark such as a save point. */
function VnGuideStep({ step, checked, onToggle }: VnGuideStepProps) {
  const { t } = useTranslation('media');

  if (!step.checkable) {
    switch (step.type) {
      case 'save':
      case 'load': {
        const Icon = step.type === 'save' ? Save : FolderOpen;
        return (
          <p className="flex flex-wrap items-center gap-2 py-1">
            <span className="badge badge-info badge-soft badge-sm">
              <Icon className="w-3 h-3" aria-hidden="true" />
              {t(`guide.steps.${step.type}`)}
              {(step.save || step.text) && (
                <span lang="ja">{step.save ? `セーブ${step.save}` : step.text}</span>
              )}
            </span>
            {step.note && (
              <span lang="ja" className="text-xs text-base-content/70">
                {step.note}
              </span>
            )}
          </p>
        );
      }
      case 'chapter':
        return (
          <p lang="ja" className="divider divider-start my-2 text-sm font-semibold">
            {step.text}
          </p>
        );
      case 'route':
        return (
          <p lang="ja" className="flex items-center gap-2 py-1 text-sm font-semibold">
            <GitBranch className="w-4 h-4 shrink-0 text-primary" aria-hidden="true" />
            {step.text}
          </p>
        );
      default:
        return (
          <p lang="ja" className="py-0.5 text-xs text-base-content/70">
            {step.text}
          </p>
        );
    }
  }

  const ending = step.type === 'ending';
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-field px-2 py-1.5 hover:bg-base-200 ${
        ending ? 'bg-secondary/10 font-semibold' : ''
      }`}
    >
      <input
        type="checkbox"
        className="checkbox checkbox-primary checkbox-sm mt-0.5"
        checked={checked}
        onChange={(event) => onToggle(step.id, event.target.checked)}
      />
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        {ending && <Flag className="w-4 h-4 shrink-0 text-secondary" aria-hidden="true" />}
        {step.type === 'map' && (
          <MapIcon className="w-4 h-4 shrink-0 text-base-content/70" aria-hidden="true" />
        )}
        <span
          lang={step.text ? 'ja' : undefined}
          className={`wrap-anywhere ${checked ? 'line-through text-base-content/70' : ''}`}
        >
          {step.text || t('guide.steps.scene')}
        </span>
        {step.alt && (
          <span lang="ja" className="wrap-anywhere text-base-content/70">
            / {step.alt}
          </span>
        )}
        {step.effects?.map((effect, index) => (
          <span key={index} lang="ja" className="badge badge-success badge-soft badge-sm">
            {effect}
          </span>
        ))}
        {step.optional && (
          <span className="badge badge-soft badge-sm">{t('guide.steps.optional')}</span>
        )}
        {step.alternative && (
          <span className="badge badge-warning badge-soft badge-sm">
            {t('guide.steps.alternative')}
          </span>
        )}
      </span>
    </label>
  );
}

export default memo(VnGuideStep);
