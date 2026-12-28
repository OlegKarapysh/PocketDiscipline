import { Component } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { SectionCard } from '../../../../shared/components/section-card/section-card';

// Shows the type roles and the scales of `_tokens.scss`. The stylesheet draws each step from the token
// maps, so a changed value shows here by itself; a new step needs its name added below.
@Component({
  selector: 'app-scale-samples',
  imports: [MatIconModule, SectionCard],
  templateUrl: './scale-samples.html',
  styleUrl: './scale-samples.scss',
})
export class ScaleSamples {
  readonly typeRoles = [
    'headline-small',
    'title-large',
    'title-medium',
    'title-small',
    'body-large',
    'body-medium',
    'body-small',
    'label-large',
    'label-medium',
    'label-small',
  ] as const;
  readonly spaceSteps = [1, 2, 3, 4, 5, 6, 8, 12] as const;
  readonly radii = ['xs', 'sm', 'md', 'lg', 'xl', 'pill'] as const;
  readonly iconSizes = ['xs', 'sm', 'md', 'lg'] as const;
  readonly numericSizes = ['sm', 'md', 'lg', 'xl', 'xxl', 'display'] as const;
  readonly elevations = [1, 2] as const;
  readonly motionSpeeds = ['fast', 'slow'] as const;
}
