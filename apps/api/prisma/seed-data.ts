/**
 * Development catalogue. Reference ranges are common adult ranges for demos;
 * a real laboratory must replace them with the ranges for its own analysers.
 */
type Range = [number | null, number | null]
type P = [code: string, name: string, group: string, unit: string, decimals: number, ranges: Range | { M: Range; F: Range }, description: string]

export const parameters: P[] = [
  ['HB', 'Hemoglobin', 'Complete blood count', 'g/dL', 1, { M: [13, 17], F: [12, 15] }, 'Hemoglobin is the protein in red blood cells that carries oxygen around the body.'],
  ['RBC', 'RBC count', 'Complete blood count', 'million/µL', 2, { M: [4.5, 5.5], F: [3.8, 4.8] }, 'The number of red blood cells in your blood.'],
  ['PCV', 'Hematocrit', 'Complete blood count', '%', 1, { M: [40, 50], F: [36, 46] }, 'The share of your blood made up of red blood cells.'],
  ['MCV', 'MCV', 'Complete blood count', 'fL', 1, [83, 101], 'The average size of your red blood cells.'],
  ['MCH', 'MCH', 'Complete blood count', 'pg', 1, [27, 32], 'The average amount of hemoglobin in each red blood cell.'],
  ['MCHC', 'MCHC', 'Complete blood count', 'g/dL', 1, [31.5, 34.5], 'How concentrated the hemoglobin is inside red blood cells.'],
  ['RDW', 'RDW-CV', 'Complete blood count', '%', 1, [11.6, 14], 'How much your red blood cells vary in size.'],
  ['WBC', 'WBC count', 'Complete blood count', '/µL', 0, [4000, 10000], 'White blood cells help the body fight infection.'],
  ['NEUT', 'Neutrophils', 'Complete blood count', '%', 0, [40, 80], 'The most common white blood cells, often first to respond to bacteria.'],
  ['LYMP', 'Lymphocytes', 'Complete blood count', '%', 0, [20, 40], 'White blood cells that deal with viruses and make antibodies.'],
  ['EOS', 'Eosinophils', 'Complete blood count', '%', 0, [1, 6], 'White blood cells that respond to allergies and some parasites.'],
  ['MONO', 'Monocytes', 'Complete blood count', '%', 0, [2, 10], 'White blood cells that clear away damaged cells.'],
  ['PLT', 'Platelet count', 'Complete blood count', '/µL', 0, [150000, 410000], 'Platelets help blood to clot.'],
  ['ESR', 'ESR', 'Inflammation', 'mm/hr', 0, { M: [0, 15], F: [0, 20] }, 'A general sign of inflammation somewhere in the body.'],
  ['CRP', 'C-reactive protein', 'Inflammation', 'mg/L', 1, [0, 5], 'A protein the liver makes when there is inflammation.'],
  ['FBS', 'Fasting blood glucose', 'Diabetes', 'mg/dL', 0, [70, 99], 'The sugar in your blood after not eating overnight.'],
  ['PPBS', 'Post-meal blood glucose', 'Diabetes', 'mg/dL', 0, [70, 139], 'The sugar in your blood two hours after a meal.'],
  ['HBA1C', 'HbA1c', 'Diabetes', '%', 1, [4, 5.6], 'Your average blood sugar over the last two to three months.'],
  ['EAG', 'Estimated average glucose', 'Diabetes', 'mg/dL', 0, [68, 114], 'HbA1c written as an everyday sugar reading.'],
  ['INSF', 'Fasting insulin', 'Diabetes', 'µIU/mL', 1, [2.6, 24.9], 'Insulin is the hormone that moves sugar from blood into cells.'],
  ['CHOL', 'Total cholesterol', 'Lipids', 'mg/dL', 0, [null, 200], 'All the cholesterol in your blood added together.'],
  ['TRIG', 'Triglycerides', 'Lipids', 'mg/dL', 0, [null, 150], 'A type of fat the body stores for energy.'],
  ['HDL', 'HDL cholesterol', 'Lipids', 'mg/dL', 0, { M: [40, null], F: [50, null] }, 'Often called good cholesterol because it carries fat away from the arteries.'],
  ['LDL', 'LDL cholesterol', 'Lipids', 'mg/dL', 0, [null, 100], 'Often called bad cholesterol because it can build up in the arteries.'],
  ['VLDL', 'VLDL cholesterol', 'Lipids', 'mg/dL', 0, [null, 30], 'A carrier for triglycerides in the blood.'],
  ['NHDL', 'Non-HDL cholesterol', 'Lipids', 'mg/dL', 0, [null, 130], 'Total cholesterol minus the good HDL part.'],
  ['CHR', 'Cholesterol to HDL ratio', 'Lipids', 'ratio', 1, [null, 5], 'Total cholesterol compared with HDL.'],
  ['TBIL', 'Total bilirubin', 'Liver', 'mg/dL', 2, [0.2, 1.2], 'A yellow substance made when old red blood cells break down.'],
  ['DBIL', 'Direct bilirubin', 'Liver', 'mg/dL', 2, [0, 0.3], 'The part of bilirubin the liver has already processed.'],
  ['SGOT', 'AST (SGOT)', 'Liver', 'U/L', 0, [null, 40], 'An enzyme found in the liver, heart and muscles.'],
  ['SGPT', 'ALT (SGPT)', 'Liver', 'U/L', 0, [null, 41], 'An enzyme found mostly in liver cells.'],
  ['ALP', 'Alkaline phosphatase', 'Liver', 'U/L', 0, [40, 129], 'An enzyme from the liver, bile ducts and bones.'],
  ['GGT', 'GGT', 'Liver', 'U/L', 0, { M: [8, 61], F: [5, 36] }, 'An enzyme linked to the liver and bile ducts.'],
  ['TPRO', 'Total protein', 'Liver', 'g/dL', 1, [6.4, 8.3], 'All the protein in the liquid part of your blood.'],
  ['ALB', 'Albumin', 'Liver', 'g/dL', 1, [3.5, 5.2], 'The main protein made by the liver.'],
  ['GLOB', 'Globulin', 'Liver', 'g/dL', 1, [2, 3.5], 'A group of proteins that includes antibodies.'],
  ['CREA', 'Creatinine', 'Kidney', 'mg/dL', 2, { M: [0.7, 1.3], F: [0.6, 1.1] }, 'A waste product from muscles that the kidneys filter out.'],
  ['UREA', 'Blood urea', 'Kidney', 'mg/dL', 0, [17, 43], 'A waste product made when the body breaks down protein.'],
  ['BUN', 'Blood urea nitrogen', 'Kidney', 'mg/dL', 1, [7, 20], 'The nitrogen part of urea, another way to look at kidney function.'],
  ['URIC', 'Uric acid', 'Kidney', 'mg/dL', 1, { M: [3.5, 7.2], F: [2.6, 6] }, 'A waste product that can form crystals in joints when it stays high.'],
  ['NA', 'Sodium', 'Electrolytes', 'mmol/L', 0, [136, 145], 'A salt that controls the body’s water balance.'],
  ['K', 'Potassium', 'Electrolytes', 'mmol/L', 1, [3.5, 5.1], 'A mineral that nerves, muscles and the heart rely on.'],
  ['CL', 'Chloride', 'Electrolytes', 'mmol/L', 0, [98, 107], 'A mineral that works with sodium to balance fluids.'],
  ['CA', 'Calcium', 'Bone', 'mg/dL', 1, [8.6, 10.2], 'A mineral that keeps bones, nerves and muscles working.'],
  ['PHOS', 'Phosphorus', 'Bone', 'mg/dL', 1, [2.5, 4.5], 'A mineral that works with calcium in bones.'],
  ['T3', 'Total T3', 'Thyroid', 'ng/mL', 2, [0.8, 2], 'A thyroid hormone that sets how fast the body uses energy.'],
  ['T4', 'Total T4', 'Thyroid', 'µg/dL', 1, [5.1, 14.1], 'The main hormone made by the thyroid gland.'],
  ['TSH', 'TSH', 'Thyroid', 'µIU/mL', 2, [0.4, 4.2], 'A signal from the brain that tells the thyroid how hard to work.'],
  ['FT3', 'Free T3', 'Thyroid', 'pg/mL', 2, [2, 4.4], 'The active part of T3.'],
  ['FT4', 'Free T4', 'Thyroid', 'ng/dL', 2, [0.9, 1.7], 'The active part of T4.'],
  ['VITD', 'Vitamin D (25-OH)', 'Vitamins', 'ng/mL', 1, [30, 100], 'A vitamin the skin makes in sunlight. It helps the body absorb calcium.'],
  ['VITB12', 'Vitamin B12', 'Vitamins', 'pg/mL', 0, [197, 771], 'A vitamin that nerves and red blood cells need.'],
  ['FOL', 'Folate', 'Vitamins', 'ng/mL', 1, [3.9, 26.8], 'A B vitamin the body uses to make new cells.'],
  ['IRON', 'Iron', 'Iron', 'µg/dL', 0, { M: [65, 175], F: [50, 170] }, 'The iron moving through your blood right now.'],
  ['TIBC', 'TIBC', 'Iron', 'µg/dL', 0, [250, 425], 'How much iron your blood could carry.'],
  ['TSAT', 'Transferrin saturation', 'Iron', '%', 0, [20, 50], 'The share of iron carriers that are in use.'],
  ['FERR', 'Ferritin', 'Iron', 'ng/mL', 0, { M: [30, 400], F: [13, 150] }, 'The iron your body has in storage.'],
  ['LH', 'LH', 'Hormones', 'mIU/mL', 1, { M: [1.7, 8.6], F: [2.4, 12.6] }, 'A hormone that helps control the reproductive system. In women it changes through the cycle.'],
  ['FSH', 'FSH', 'Hormones', 'mIU/mL', 1, { M: [1.5, 12.4], F: [3.5, 12.5] }, 'A hormone that helps eggs and sperm develop. In women it changes through the cycle.'],
  ['PRL', 'Prolactin', 'Hormones', 'ng/mL', 1, { M: [4, 15.2], F: [4.8, 23.3] }, 'The hormone that starts milk production.'],
  ['TEST', 'Total testosterone', 'Hormones', 'ng/dL', 0, { M: [249, 836], F: [8, 48] }, 'A sex hormone found in men and, at lower levels, in women.'],
  ['CORT', 'Cortisol (morning)', 'Hormones', 'µg/dL', 1, [6.2, 19.4], 'A hormone linked to stress and the sleep cycle.'],
  ['BHCG', 'Beta hCG', 'Pregnancy', 'mIU/mL', 1, [null, 5], 'A hormone made during pregnancy. The range shown is for people who are not pregnant.'],
  ['UPH', 'Urine pH', 'Urine', '', 1, [5, 8], 'How acidic the urine is.'],
  ['USG', 'Specific gravity', 'Urine', '', 3, [1.005, 1.03], 'How concentrated the urine is.'],
  ['UWBC', 'Pus cells', 'Urine', '/HPF', 0, [0, 5], 'White blood cells seen in urine.'],
  ['URBC', 'Red blood cells', 'Urine', '/HPF', 0, [0, 2], 'Red blood cells seen in urine.'],
  ['PSA', 'Prostate specific antigen', 'Heart and screening', 'ng/mL', 2, [null, 4], 'A protein made by the prostate.'],
  ['HSCRP', 'hs-CRP', 'Heart and screening', 'mg/L', 2, [null, 3], 'A sensitive inflammation marker used when looking at heart health.'],
  ['HCY', 'Homocysteine', 'Heart and screening', 'µmol/L', 1, [null, 15], 'An amino acid that B vitamins help to clear.'],
  ['LPA', 'Lipoprotein (a)', 'Heart and screening', 'mg/dL', 0, [null, 30], 'An inherited type of cholesterol particle.'],
]

const CBC = ['HB', 'RBC', 'PCV', 'MCV', 'MCH', 'MCHC', 'RDW', 'WBC', 'NEUT', 'LYMP', 'EOS', 'MONO', 'PLT']
const LIPID = ['CHOL', 'TRIG', 'HDL', 'LDL', 'VLDL', 'NHDL', 'CHR']
const LIVER = ['TBIL', 'DBIL', 'SGOT', 'SGPT', 'ALP', 'GGT', 'TPRO', 'ALB', 'GLOB']
const KIDNEY = ['CREA', 'UREA', 'BUN', 'URIC']
const LYTES = ['NA', 'K', 'CL']
const THY = ['T3', 'T4', 'TSH']
const IRON = ['IRON', 'TIBC', 'TSAT', 'FERR']
const URINE = ['UPH', 'USG', 'UWBC', 'URBC']

export const categories = [
  ['full-body', 'Full body checkups', 'PATHOLOGY', 'human', '#0B7A75', 'Broad panels that look at many organs at once.'],
  ['blood', 'Blood tests', 'PATHOLOGY', 'water', '#C2413B', 'Counts and markers from a small blood sample.'],
  ['diabetes', 'Diabetes', 'PATHOLOGY', 'diabetes', '#2F6FDE', 'Sugar and insulin tests.'],
  ['thyroid', 'Thyroid', 'PATHOLOGY', 'butterfly', '#7A4FCF', 'Thyroid hormone levels.'],
  ['liver', 'Liver', 'PATHOLOGY', 'stomach', '#A8611A', 'Enzymes and proteins made by the liver.'],
  ['kidney', 'Kidney', 'PATHOLOGY', 'kettle', '#B0417F', 'Waste products and salts filtered by the kidneys.'],
  ['heart', 'Heart and lipids', 'PATHOLOGY', 'heart-pulse', '#D1435B', 'Cholesterol and heart markers.'],
  ['vitamins', 'Vitamins', 'PATHOLOGY', 'pill', '#B87900', 'Vitamin D, B12, iron and folate.'],
  ['hormones', 'Hormones', 'PATHOLOGY', 'molecule', '#4660C4', 'Reproductive and stress hormones.'],
  ['pregnancy', 'Pregnancy', 'PATHOLOGY', 'human-pregnant', '#C0508A', 'Tests used before and during pregnancy.'],
  ['preventive', 'Preventive packages', 'PATHOLOGY', 'shield-check', '#1F7A4D', 'Packages planned around age and lifestyle.'],
  ['other', 'Other tests', 'PATHOLOGY', 'test-tube', '#51666B', 'Urine and inflammation tests.'],
  ['imaging', 'Scans and imaging', 'RADIOLOGY', 'radiology-box', '#33548C', 'X-ray, MRI, CT and ultrasound at partner centres.'],
] as const

interface T { slug: string; name: string; cat: string; mrp: number; price: number; sample?: string; fast?: number; tat?: number; params: string[]; alias?: string[]; pop?: boolean; about: string; prep?: string }
export const tests: T[] = [
  { slug: 'complete-blood-count', name: 'Complete blood count (CBC)', cat: 'blood', mrp: 450, price: 249, tat: 12, params: CBC, alias: ['CBC', 'Hemogram', 'cbc'], pop: true, about: 'Counts your red cells, white cells and platelets. It is often the first test a doctor asks for.' },
  { slug: 'hemoglobin', name: 'Hemoglobin', cat: 'blood', mrp: 180, price: 99, tat: 12, params: ['HB'], alias: ['Hb', 'hb', 'HB'], about: 'Measures the protein that carries oxygen in your blood.' },
  { slug: 'esr', name: 'ESR', cat: 'other', mrp: 200, price: 120, tat: 12, params: ['ESR'], about: 'A general marker of inflammation.' },
  { slug: 'crp', name: 'C-reactive protein (CRP)', cat: 'other', mrp: 650, price: 399, params: ['CRP'], alias: ['CRP', 'crp'], about: 'Shows whether there is inflammation in the body.' },
  { slug: 'fasting-blood-sugar', name: 'Fasting blood sugar', cat: 'diabetes', mrp: 150, price: 79, tat: 8, sample: 'Blood (fluoride)', fast: 8, params: ['FBS'], alias: ['FBS', 'Sugar', 'Glucose', 'fbs', 'sugar', 'glucose'], pop: true, about: 'Checks blood sugar after an overnight fast.' },
  { slug: 'post-meal-sugar', name: 'Post-meal blood sugar', cat: 'diabetes', mrp: 150, price: 79, tat: 8, sample: 'Blood (fluoride)', params: ['PPBS'], alias: ['PPBS', 'ppbs', 'sugar'], about: 'Checks blood sugar two hours after a meal.', prep: 'Choose a slot two hours after the start of a full meal.' },
  { slug: 'hba1c', name: 'HbA1c', cat: 'diabetes', mrp: 600, price: 349, sample: 'Blood (EDTA)', params: ['HBA1C', 'EAG'], alias: ['Sugar', 'A1C', 'a1c', 'sugar', 'diabetes'], pop: true, about: 'Shows your average blood sugar over the last three months.' },
  { slug: 'fasting-insulin', name: 'Fasting insulin', cat: 'diabetes', mrp: 900, price: 599, fast: 10, params: ['INSF'], about: 'Measures insulin after an overnight fast.' },
  { slug: 'thyroid-profile', name: 'Thyroid profile (T3, T4, TSH)', cat: 'thyroid', mrp: 700, price: 379, params: THY, alias: ['TFT', 'T3', 'T4', 'TSH', 'tsh'], pop: true, about: 'The standard check of how well your thyroid is working.', prep: 'A morning sample is best. If you take thyroid medicine, ask your doctor whether to take it before the sample.' },
  { slug: 'tsh', name: 'TSH', cat: 'thyroid', mrp: 350, price: 199, params: ['TSH'], about: 'The single most used thyroid screening test.' },
  { slug: 'free-thyroid', name: 'Free T3 and free T4', cat: 'thyroid', mrp: 900, price: 549, params: ['FT3', 'FT4'], about: 'Measures the active part of your thyroid hormones.' },
  { slug: 'liver-function-test', name: 'Liver function test (LFT)', cat: 'liver', mrp: 800, price: 429, params: LIVER, alias: ['LFT', 'lft'], pop: true, about: 'Looks at enzymes, bilirubin and proteins linked to the liver.' },
  { slug: 'sgpt', name: 'ALT (SGPT)', cat: 'liver', mrp: 200, price: 119, params: ['SGPT'], about: 'A single liver enzyme.' },
  { slug: 'kidney-function-test', name: 'Kidney function test (KFT)', cat: 'kidney', mrp: 850, price: 449, params: [...KIDNEY, ...LYTES], alias: ['KFT', 'RFT', 'kft', 'rft'], pop: true, about: 'Checks how well your kidneys clear waste and balance salts.' },
  { slug: 'creatinine', name: 'Creatinine', cat: 'kidney', mrp: 200, price: 119, params: ['CREA'], about: 'A waste product used to judge kidney function.' },
  { slug: 'uric-acid', name: 'Uric acid', cat: 'kidney', mrp: 220, price: 129, params: ['URIC'], about: 'Often checked when joints are painful.' },
  { slug: 'lipid-profile', name: 'Lipid profile', cat: 'heart', mrp: 700, price: 379, fast: 10, params: LIPID, alias: ['Cholesterol', 'cholesterol', 'lipid'], pop: true, about: 'Measures cholesterol and triglycerides.' },
  { slug: 'cardiac-markers', name: 'Heart risk markers', cat: 'heart', mrp: 2600, price: 1599, tat: 36, params: ['HSCRP', 'HCY', 'LPA'], alias: ['cardiac', 'heart'], about: 'Three extra markers doctors may use along with cholesterol.' },
  { slug: 'vitamin-d', name: 'Vitamin D (25-OH)', cat: 'vitamins', mrp: 1500, price: 699, params: ['VITD'], pop: true, about: 'Shows how much vitamin D your body has stored.' },
  { slug: 'vitamin-b12', name: 'Vitamin B12', cat: 'vitamins', mrp: 1200, price: 599, params: ['VITB12'], alias: ['B12', 'b12'], pop: true, about: 'Important for nerves and red blood cells, and often low in vegetarian diets.' },
  { slug: 'iron-studies', name: 'Iron studies', cat: 'vitamins', mrp: 1100, price: 649, fast: 8, params: IRON, alias: ['Ferritin', 'ferritin', 'iron'], about: 'Shows the iron in your blood and in storage.' },
  { slug: 'folate', name: 'Folate', cat: 'vitamins', mrp: 1100, price: 699, params: ['FOL'], about: 'A B vitamin that matters before and during pregnancy.' },
  { slug: 'female-hormones', name: 'Female hormone panel', cat: 'hormones', mrp: 1900, price: 1099, params: ['LH', 'FSH', 'PRL', 'TEST'], alias: ['PCOS', 'PCOD', 'pcos'], about: 'Hormones often checked for irregular periods.', prep: 'Usually taken on day 2 to 5 of the cycle. Follow your doctor’s advice on timing.' },
  { slug: 'testosterone', name: 'Total testosterone', cat: 'hormones', mrp: 900, price: 549, params: ['TEST'], about: 'Best measured in the morning, when levels are highest.', prep: 'Choose a slot before 10 AM.' },
  { slug: 'cortisol', name: 'Cortisol (morning)', cat: 'hormones', mrp: 900, price: 549, params: ['CORT'], about: 'A stress hormone that peaks in the morning.', prep: 'Choose a slot between 7 and 9 AM.' },
  { slug: 'beta-hcg', name: 'Beta hCG', cat: 'pregnancy', mrp: 900, price: 549, tat: 12, params: ['BHCG'], alias: ['hcg', 'pregnancy'], about: 'A blood test used to confirm and follow a pregnancy.' },
  { slug: 'antenatal-panel', name: 'Antenatal panel', cat: 'pregnancy', mrp: 2600, price: 1499, sample: 'Blood (serum), Blood (EDTA), Urine', params: [...CBC, 'FBS', 'TSH', ...URINE], about: 'A group of tests usually done early in pregnancy.' },
  { slug: 'urine-routine', name: 'Urine routine', cat: 'other', mrp: 200, price: 119, tat: 12, sample: 'Urine', params: URINE, alias: ['urine'], about: 'A basic check of a urine sample.', prep: 'Collect a mid-stream sample in the container we bring.' },
  { slug: 'calcium-phosphorus', name: 'Calcium and phosphorus', cat: 'other', mrp: 450, price: 279, params: ['CA', 'PHOS'], about: 'Two minerals that keep bones strong.' },
  { slug: 'psa', name: 'PSA', cat: 'other', mrp: 900, price: 549, params: ['PSA'], alias: ['prostate'], about: 'A blood test linked to prostate health, usually discussed with a doctor first.' },
]

const ESSENTIAL = [...CBC, 'FBS', 'HBA1C', 'EAG', ...LIPID, ...LIVER, ...KIDNEY, ...THY]
export const packages = [
  { slug: 'essential-full-body', name: 'Essential full body checkup', tagline: 'The basics, once a year', cat: 'full-body', mrp: 2999, price: 999, ideal: 'Adults under 40', badge: 'Bestseller', pop: true, params: ESSENTIAL, about: 'Covers blood count, sugar, cholesterol, liver, kidney and thyroid from one home visit.' },
  { slug: 'advanced-full-body', name: 'Advanced full body checkup', tagline: 'Adds vitamins, iron and urine', cat: 'full-body', mrp: 5499, price: 1899, ideal: 'Adults 30 and above', badge: 'Most complete', pop: true, params: [...ESSENTIAL, 'VITD', 'VITB12', ...IRON, ...LYTES, 'CA', 'PHOS', 'CRP', ...URINE], about: 'Everything in Essential, plus vitamins, iron, salts, bone minerals and a urine check.' },
  { slug: 'diabetes-care', name: 'Diabetes care', tagline: 'Follow sugar and what it affects', cat: 'diabetes', mrp: 2499, price: 899, ideal: 'People watching their sugar', badge: null, pop: true, params: ['FBS', 'HBA1C', 'EAG', ...LIPID, ...KIDNEY, ...URINE], about: 'Sugar, kidney and cholesterol tests that are usually followed together.' },
  { slug: 'womens-wellness', name: 'Women’s wellness', tagline: 'Hormones, iron, thyroid and bones', cat: 'preventive', mrp: 4999, price: 1799, ideal: 'Women 21 and above', badge: null, pop: true, params: [...CBC, 'FBS', ...THY, 'VITD', 'VITB12', ...IRON, 'CA', 'LH', 'FSH', 'PRL'], about: 'Tests that women are most often advised to keep an eye on.' },
  { slug: 'senior-citizen', name: 'Senior care', tagline: 'Planned for age 60 and up', cat: 'preventive', mrp: 5999, price: 1999, ideal: 'Adults 60 and above', badge: null, pop: true, params: [...ESSENTIAL, 'VITD', 'VITB12', ...LYTES, 'CA', 'PHOS', 'ESR', ...URINE], about: 'A yearly panel with extra attention to bones, salts and the heart.' },
  { slug: 'heart-health', name: 'Heart health', tagline: 'Cholesterol and beyond', cat: 'heart', mrp: 3999, price: 1699, ideal: 'Family history of heart disease', badge: null, pop: false, params: [...LIPID, 'HSCRP', 'HCY', 'LPA', 'FBS', 'HBA1C', 'EAG', 'CREA', 'K'], about: 'Cholesterol with three extra markers and sugar.' },
  { slug: 'vitamin-check', name: 'Vitamin check', tagline: 'Tired often? A place to start', cat: 'vitamins', mrp: 3499, price: 1199, ideal: 'Vegetarians and desk workers', badge: null, pop: true, params: ['VITD', 'VITB12', 'FOL', ...IRON, 'HB', 'CA'], about: 'Vitamin D, B12, folate and iron together.' },
  { slug: 'fever-panel', name: 'Fever panel', tagline: 'First tests for a fever', cat: 'blood', mrp: 1499, price: 649, ideal: 'Fever for more than two days', badge: null, pop: false, params: [...CBC, 'ESR', 'CRP', 'SGOT', 'SGPT', ...URINE], about: 'Blood count, inflammation and urine. See a doctor for any fever that lasts.' },
]

interface S { slug: string; name: string; mod: 'XRAY' | 'MRI' | 'CT' | 'ULTRASOUND'; mrp: number; price: number; about: string; prep: string; rx: boolean; pop?: boolean; alias?: string[] }
const noMetal = 'Leave jewellery and metal at home. Tell the centre about any implant, pacemaker or pregnancy.'
export const scans: S[] = [
  { slug: 'xray-chest', name: 'X-ray chest (PA view)', mod: 'XRAY', mrp: 600, price: 350, about: 'A quick image of the lungs, heart and ribs.', prep: 'Remove metal from the chest area. Tell the centre if you could be pregnant.', rx: true, pop: true, alias: ['xray', 'X-ray'] },
  { slug: 'xray-knee', name: 'X-ray knee (both, AP and lateral)', mod: 'XRAY', mrp: 900, price: 550, about: 'Shows the bones and joint space in the knees.', prep: 'Wear loose clothes. Tell the centre if you could be pregnant.', rx: true, alias: ['xray', 'X-ray'] },
  { slug: 'xray-spine', name: 'X-ray lower back', mod: 'XRAY', mrp: 1000, price: 600, about: 'Shows the bones of the lower spine.', prep: 'Remove metal from the waist. Tell the centre if you could be pregnant.', rx: true, alias: ['xray', 'X-ray'] },
  { slug: 'mri-brain', name: 'MRI brain', mod: 'MRI', mrp: 8500, price: 5200, about: 'Detailed images of the brain without radiation.', prep: noMetal, rx: true, pop: true },
  { slug: 'mri-knee', name: 'MRI knee (single)', mod: 'MRI', mrp: 8000, price: 4900, about: 'Shows ligaments, cartilage and soft tissue in the knee.', prep: noMetal, rx: true },
  { slug: 'mri-lumbar-spine', name: 'MRI lower back', mod: 'MRI', mrp: 8500, price: 5200, about: 'Shows discs and nerves in the lower spine.', prep: noMetal, rx: true },
  { slug: 'ct-head', name: 'CT head (plain)', mod: 'CT', mrp: 3500, price: 2200, about: 'Fast cross-section images of the head.', prep: 'Remove metal from the head and neck. Tell the centre if you could be pregnant.', rx: true, pop: true },
  { slug: 'ct-chest', name: 'CT chest (HRCT)', mod: 'CT', mrp: 5000, price: 3200, about: 'High resolution images of the lungs.', prep: 'Remove metal from the chest. Tell the centre if you could be pregnant.', rx: true, alias: ['HRCT', 'hrct'] },
  { slug: 'ct-abdomen', name: 'CT abdomen', mod: 'CT', mrp: 7500, price: 4800, about: 'Cross-section images of the organs in the belly.', prep: 'Do not eat for 4 hours before. A recent creatinine result may be needed if contrast is used.', rx: true },
  { slug: 'usg-abdomen', name: 'Ultrasound whole abdomen', mod: 'ULTRASOUND', mrp: 1800, price: 999, about: 'Sound-wave images of the liver, kidneys and other organs.', prep: 'Do not eat for 6 hours. Drink 4 to 5 glasses of water an hour before and keep a full bladder.', rx: true, pop: true, alias: ['USG', 'Sonography', 'usg', 'sonography'] },
  { slug: 'usg-pelvis', name: 'Ultrasound pelvis', mod: 'ULTRASOUND', mrp: 1500, price: 850, about: 'Sound-wave images of the pelvic organs.', prep: 'Drink 4 to 5 glasses of water an hour before and keep a full bladder.', rx: true, alias: ['USG', 'usg'] },
  { slug: 'usg-thyroid', name: 'Ultrasound neck (thyroid)', mod: 'ULTRASOUND', mrp: 1600, price: 900, about: 'Sound-wave images of the thyroid gland.', prep: 'No preparation is needed.', rx: true, alias: ['USG', 'usg'] },
]

export const labs = [
  { key: 'GGN', name: 'Glocal Health Lab, Gurugram', kind: 'LAB', address: 'Plot 24, Sector 18', city: 'Gurugram', pincode: '122015', lat: 28.4946, lng: 77.0722, pins: ['122001', '122002', '122003', '122009', '122011', '122015', '122016', '122017', '122018', '110001', '110016', '110017', '110019', '110048', '110070', '201301', '201304'] },
  { key: 'BLR', name: 'Glocal Health Lab, Bengaluru', kind: 'LAB', address: '12, 100 Feet Road, Indiranagar', city: 'Bengaluru', pincode: '560038', lat: 12.9719, lng: 77.6412, pins: ['560001', '560008', '560034', '560037', '560038', '560066', '560076', '560095', '560102', '560103'] },
  { key: 'MUM', name: 'Glocal Health Lab, Mumbai', kind: 'LAB', address: '5, Andheri Kurla Road, Andheri East', city: 'Mumbai', pincode: '400059', lat: 19.1136, lng: 72.8697, pins: ['400001', '400013', '400050', '400051', '400053', '400059', '400069', '400076', '400093', '400101'] },
  { key: 'I1', name: 'ClearView Imaging, Sector 44', kind: 'IMAGING', address: 'Ground floor, Sector 44', city: 'Gurugram', pincode: '122003', lat: 28.4511, lng: 77.0727, pins: [] },
  { key: 'I2', name: 'Prism Scan Centre, Saket', kind: 'IMAGING', address: 'J Block, Saket', city: 'New Delhi', pincode: '110017', lat: 28.5245, lng: 77.2066, pins: [] },
  { key: 'I3', name: 'Lakeside Diagnostics, Koramangala', kind: 'IMAGING', address: '80 Feet Road, Koramangala', city: 'Bengaluru', pincode: '560034', lat: 12.9352, lng: 77.6245, pins: [] },
  { key: 'I4', name: 'Harbour Imaging, Bandra', kind: 'IMAGING', address: 'Hill Road, Bandra West', city: 'Mumbai', pincode: '400050', lat: 19.0544, lng: 72.8302, pins: [] },
] as const

export const doctors = [
  { name: 'Dr. Asha Menon', kind: 'DOCTOR', specialization: 'General physician', qualification: 'MBBS, MD (Medicine)', years: 14, fee: 499, langs: ['English', 'Hindi', 'Malayalam'], bio: 'Helps patients make sense of routine test results and plan next steps.' },
  { name: 'Dr. Rohan Iyer', kind: 'DOCTOR', specialization: 'Endocrinologist', qualification: 'MBBS, MD, DM (Endocrinology)', years: 11, fee: 899, langs: ['English', 'Hindi', 'Tamil'], bio: 'Works with people managing thyroid, diabetes and hormone concerns.' },
  { name: 'Dr. Farah Siddiqui', kind: 'DOCTOR', specialization: 'Gynaecologist', qualification: 'MBBS, MS (OBG)', years: 16, fee: 799, langs: ['English', 'Hindi', 'Urdu'], bio: 'Supports women through periods, pregnancy and menopause.' },
  { name: 'Dr. Vikram Rao', kind: 'DOCTOR', specialization: 'Cardiologist', qualification: 'MBBS, MD, DM (Cardiology)', years: 19, fee: 999, langs: ['English', 'Kannada', 'Hindi'], bio: 'Focuses on prevention, blood pressure and cholesterol.' },
  { name: 'Neha Kulkarni', kind: 'DIETITIAN', specialization: 'Clinical dietitian', qualification: 'MSc (Clinical Nutrition), RD', years: 9, fee: 399, langs: ['English', 'Hindi', 'Marathi'], bio: 'Builds simple plans around the food you already cook at home.' },
  { name: 'Arjun Bedi', kind: 'DIETITIAN', specialization: 'Sports nutritionist', qualification: 'MSc (Sports Nutrition)', years: 6, fee: 449, langs: ['English', 'Hindi', 'Punjabi'], bio: 'Plans for active people and for steady weight change.' },
] as const

export const coupons = [
  { code: 'FIRST20', title: '20% off your first booking', description: 'Up to ₹300 off.', type: 'PERCENT', value: 20, maxDiscount: 30000, minOrder: 49900, firstBookingOnly: true, perUserLimit: 1 },
  { code: 'FAMILY150', title: '₹150 off family orders', description: 'On orders of ₹1,500 or more.', type: 'FLAT', value: 15000, maxDiscount: null, minOrder: 150000, firstBookingOnly: false, perUserLimit: 5 },
  { code: 'CARE10', title: '10% off every order', description: 'Up to ₹200 off.', type: 'PERCENT', value: 10, maxDiscount: 20000, minOrder: 29900, firstBookingOnly: false, perUserLimit: 10 },
] as const

export const offers = [
  { title: 'Full body checkup from ₹999', subtitle: '43 values from one home visit', ctaLabel: 'Book now', link: '/package/essential-full-body', couponCode: 'FIRST20', theme: 'teal' },
  { title: 'Scans near you', subtitle: 'X-ray, MRI, CT and ultrasound at partner centres', ctaLabel: 'Find a centre', link: '/radiology', couponCode: null, theme: 'indigo' },
  { title: 'Feeling tired lately?', subtitle: 'Check vitamin D, B12 and iron together', ctaLabel: 'See what’s included', link: '/package/vitamin-check', couponCode: null, theme: 'amber' },
] as const

export const plans = [
  { slug: 'care-6', name: 'Care 6', description: 'Six months of member prices for you and your family.', price: 49900, months: 6, discountPercent: 8, benefits: ['8% off every test and package', 'Works for everyone in your family', 'Adds up with coupons'] },
  { slug: 'care-12', name: 'Care 12', description: 'A full year of member prices.', price: 79900, months: 12, discountPercent: 12, benefits: ['12% off every test and package', 'Works for everyone in your family', 'Adds up with coupons'] },
]

export const articleCategories = [['nutrition', 'Nutrition'], ['tests-explained', 'Tests explained'], ['fitness', 'Fitness'], ['sleep-mind', 'Sleep and mind']] as const
const note = '\n\nThis article is general information. Talk to a doctor about your own health.'
export const articles = [
  { slug: 'how-to-prepare-for-a-blood-test', cat: 'tests-explained', title: 'How to prepare for a blood test', theme: 'teal', icon: 'water', min: 3, summary: 'Fasting, water, medicines and what to tell the collector.', body: `Most blood tests need very little preparation. A few simple steps make the sample easier to take and the result easier to read.\n\n## If your test needs fasting\n\nFasting means no food, tea, coffee or juice for the number of hours shown on the test page. Plain water is fine, and it helps: being well hydrated makes veins easier to find.\n\nEarly morning slots work best, because most of the fasting happens while you sleep.\n\n## Medicines\n\nDo not stop a medicine on your own. Ask your doctor whether to take it before or after the sample. Some supplements, such as biotin, can affect certain results, so mention them too.\n\n## On the day\n\n- Wear a sleeve that rolls up easily.\n- Tell the collector if you have fainted during a blood test before, or if you take blood thinners.\n- Check that your name on each tube is right.\n\n## Afterwards\n\nPress on the spot for a few minutes and avoid heavy lifting with that arm for a few hours. Eat something if you were fasting.${note}` },
  { slug: 'understanding-hba1c', cat: 'tests-explained', title: 'HbA1c in plain words', theme: 'indigo', icon: 'diabetes', min: 4, summary: 'What the three-month sugar test measures, and what it does not.', body: `A finger-prick reading is a snapshot. HbA1c is closer to a three-month average.\n\n## How it works\n\nSugar in your blood sticks to hemoglobin, the protein inside red blood cells. Red cells live for about three months. The more sugar there has been over that time, the more hemoglobin has sugar attached.\n\n## Reading the number\n\nLabs usually print a range up to 5.6%. Doctors look at higher values along with other tests, your history and how you feel. One result on its own is not the whole story.\n\n## When it can mislead\n\nAnemia, recent blood loss, a transfusion, pregnancy and some inherited hemoglobin types can push the result up or down. Tell your doctor if any of these apply to you.\n\n## Do I need to fast?\n\nNo. HbA1c can be taken at any time of day.${note}` },
  { slug: 'vitamin-d-and-sunlight', cat: 'nutrition', title: 'Vitamin D: why sunny places still run low', theme: 'amber', icon: 'white-balance-sunny', min: 3, summary: 'Sun, skin, food and when to test.', body: `India gets plenty of sun, yet low vitamin D is common in surveys. Several everyday reasons explain it.\n\n## Why levels drop\n\n- We spend most daylight hours indoors.\n- Clothes and sunscreen cover the skin.\n- Darker skin needs longer in the sun to make the same amount.\n- Air pollution blocks part of the light.\n- Few Indian foods contain much vitamin D.\n\n## What helps\n\nShort, regular time outdoors with your arms uncovered helps. Egg yolk, oily fish and fortified milk add a little more.\n\n## What about supplements?\n\nVitamin D is stored in the body, so too much can be harmful. Test first, and let a doctor decide whether you need a supplement and how much.${note}` },
  { slug: 'iron-rich-indian-meals', cat: 'nutrition', title: 'Iron-rich meals from an Indian kitchen', theme: 'coral', icon: 'food-apple', min: 4, summary: 'Simple pairings that help your body take in more iron.', body: `Iron from plants is harder for the body to absorb than iron from meat. What you eat alongside it makes a real difference.\n\n## Good sources\n\n- Rajma, chana, masoor and other pulses\n- Palak, methi and amaranth leaves\n- Ragi and bajra\n- Sesame, peanuts and jaggery in small amounts\n- Egg, fish and lean meat, if you eat them\n\n## Pair it with vitamin C\n\nA squeeze of lemon on dal, a side of amla, or tomato in a sabzi helps your body take in more iron.\n\n## Keep tea for later\n\nTea and coffee make iron harder to absorb. Leave an hour between your meal and your cup.\n\n## When food is not enough\n\nIf a test shows low hemoglobin or ferritin, see a doctor. The reason matters as much as the number.${note}` },
  { slug: 'walking-after-meals', cat: 'fitness', title: 'The ten-minute walk after dinner', theme: 'teal', icon: 'walk', min: 2, summary: 'A small habit that many people manage to keep.', body: `You do not need a gym to move more. A short walk after a meal is easy to remember and needs no equipment.\n\n## Why after a meal\n\nWorking muscles use sugar from the blood. Studies have found that light walking soon after eating softens the rise in blood sugar compared with sitting.\n\n## Make it stick\n\n- Start with ten minutes after one meal a day.\n- Walk with someone.\n- Keep a pair of shoes by the door.\n- Log your steps and watch the week, not the day.\n\n## Take care\n\nIf you have chest pain, dizziness or breathlessness when you walk, stop and see a doctor. If you take medicine for diabetes, ask about the risk of low sugar.${note}` },
  { slug: 'better-sleep-in-a-week', cat: 'sleep-mind', title: 'One week to steadier sleep', theme: 'indigo', icon: 'weather-night', min: 3, summary: 'One change a night, for seven nights.', body: `Trying to fix everything at once rarely works. Try one change each night and keep the ones that help.\n\n## The week\n\n- Night 1: Choose a wake-up time and keep it, even at the weekend.\n- Night 2: Have your last tea or coffee by 2 PM.\n- Night 3: Dim the lights an hour before bed.\n- Night 4: Charge your phone outside the bedroom.\n- Night 5: Keep the room cool and dark.\n- Night 6: Write down tomorrow’s worries before you lie down.\n- Night 7: If you cannot sleep after 20 minutes, get up, read something dull, and go back when you feel sleepy.\n\n## When to get help\n\nLoud snoring with pauses, or poor sleep that lasts more than a month, is worth a visit to a doctor.${note}` },
]
