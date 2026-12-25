import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { MatMenuHarness } from '@angular/material/menu/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { RewardCard } from './reward-card';
import type { RewardItem } from '../../../../core/models/reward.model';
import type { RewardCategory } from '../../../../core/models/reward-category.model';

describe('RewardCard', () => {
  let fixture: ComponentFixture<RewardCard>;
  let mockReward: RewardItem;
  let mockCategory: RewardCategory;

  const element = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) => element().querySelector(selector)?.textContent.trim();
  const action = () => element().querySelector<HTMLButtonElement>('mat-card-actions button')!;
  const show = async (reward: Partial<RewardItem>, currentBalance = 600) => {
    fixture.componentRef.setInput('reward', { ...mockReward, ...reward });
    fixture.componentRef.setInput('currentBalance', currentBalance);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    mockReward = {
      id: 'rew-1',
      title: 'Noise-Cancelling Headphones',
      cost: 1200,
      categoryId: 'cat-tech',
      type: 'one-time',
      status: 'active',
      claimCount: 0,
      claimedAt: null,
      createdAt: 1000,
    };

    mockCategory = {
      id: 'cat-tech',
      name: 'Gear & Tech',
      color: '#3b82f6',
      icon: 'devices',
      isDefault: true,
      isProtected: false,
      createdAt: 0,
    };

    await TestBed.configureTestingModule({
      imports: [RewardCard],
    }).compileComponents();

    fixture = TestBed.createComponent(RewardCard);
    fixture.componentRef.setInput('reward', mockReward);
    fixture.componentRef.setInput('category', mockCategory);
    fixture.componentRef.setInput('currentBalance', 600);
    fixture.detectChanges();
  });

  it('should show the reward and its category', () => {
    expect(text('.card-title')).toBe('Noise-Cancelling Headphones');
    expect(text('.card-subtitle')).toBe('Gear & Tech');
    expect(text('.type-tag')).toBe('Milestone');
    expect(element().querySelector<HTMLElement>('.category-avatar')?.style.backgroundColor).toBe('rgb(59, 130, 246)');
  });

  it.each([
    [0, '0%', /Need\s*1\s*200\s*₴\s*more/],
    [600, '50%', /Need\s*600\s*₴\s*more/],
    [-300, '0%', /Need\s*1\s*500\s*₴\s*more/],
  ])('should say how much is missing with a balance of %i', async (balance, progress, missing) => {
    await show({}, balance);

    expect(text('.percentage')).toBe(progress);
    expect(action().textContent).toMatch(missing);
    expect(action().disabled).toBe(true);
  });

  it('should not offer the claim while a single hryvnia is missing', async () => {
    await show({}, 1199);

    expect(action().textContent).toMatch(/Need\s*1\s*₴\s*more/);
    expect(action().disabled).toBe(true);
  });

  it.each([1200, 1500])('should offer to claim it with a balance of %i', async (balance) => {
    const claimed: RewardItem[] = [];
    fixture.componentInstance.claim.subscribe((reward) => claimed.push(reward));
    await show({}, balance);

    expect(text('.percentage')).toBe('100%');
    expect(text('.progress-amounts')).toMatch(new RegExp('After claim\\s*' + String(balance - 1200) + '\\s*₴'));
    expect(action().textContent).toContain('Claim reward');
    action().click();

    expect(claimed).toEqual([mockReward]);
  });

  it('should not offer the claim again while it is running', async () => {
    fixture.componentRef.setInput('claiming', true);
    await show({}, 1200);

    expect(action().textContent).toContain('Claim reward');
    expect(action().disabled).toBe(true);
  });

  it('should show when a claimed reward was claimed, and not offer it again', async () => {
    await show({ status: 'claimed', claimedAt: new Date(2026, 8, 5, 12).getTime() }, 1500);

    expect(text('.claimed-tag')).toContain('Claimed');
    expect(text('.claimed-info span')).toBe('Claimed on Sep 5, 2026');
    expect(action().textContent).toContain('Completed');
    expect(action().disabled).toBe(true);
  });

  it('should count the claims of a repeatable reward once there are any', async () => {
    await show({ type: 'repeatable', claimCount: 0 });
    expect(text('.type-tag')).toBe('Repeatable treat');
    expect(text('.count-tag')).toBeUndefined();

    await show({ type: 'repeatable', claimCount: 3 });
    expect(text('.count-tag')).toBe('Claimed 3x');
  });

  it('should show a reward whose category is gone as uncategorized', async () => {
    fixture.componentRef.setInput('category', undefined);
    await fixture.whenStable();

    expect(text('.card-subtitle')).toBe('Uncategorized');
    expect(element().querySelector<HTMLElement>('.category-avatar')?.style.backgroundColor).toBe('');
  });

  it.each(['edit', 'delete'] as const)('should offer to %s it from its menu', async (output) => {
    const emitted: RewardItem[] = [];
    fixture.componentInstance[output].subscribe((reward) => emitted.push(reward));
    const menu = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatMenuHarness);

    await menu.clickItem({ text: new RegExp(output, 'i') });

    expect(emitted).toEqual([mockReward]);
  });
});
