import { TestBed } from '@angular/core/testing'
import { App } from './app'
import { PurchaseDocumentsService } from './purchase-documents.service'

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [{
        provide: PurchaseDocumentsService,
        useValue: { getAll: async () => [] },
      }],
    }).compileComponents()
  })

  it('should render the overview dashboard', async () => {
    const fixture = TestBed.createComponent(App)
    fixture.detectChanges()
    await fixture.whenStable()
    expect(fixture.nativeElement.querySelector('h1')?.textContent).toContain('ภาพรวม')
  })
})
