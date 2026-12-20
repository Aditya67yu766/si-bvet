package services

import (
	"bytes"
	"os"
	"strings"
	"testing"

	"si-bvet/internal/dto"

	"github.com/xuri/excelize/v2"
)

func TestLegacyTemplateStillDownloadsAndImports(t *testing.T) {
	workbook := excelize.NewFile()
	headers := []string{
		"Kode Sampel", "Model Sampel", "Specimen Group", "Specimen", "Hewan / Species",
		"Pengawet", "Kemasan", "Jenis Kelamin", "Umur", "Unit Umur", "Pemilik Hewan",
		"Jenis Uji", "Lokasi Sampel", "Telah Divaksin", "Total Sampel",
	}
	for i, header := range headers {
		column, _ := excelize.ColumnNumberToName(i + 1)
		if err := workbook.SetCellStr("Sheet1", column+"1", header); err != nil {
			t.Fatal(err)
		}
	}
	row := []interface{}{"LEGACY-1", "Serum", "Darah", "Serum", "Ayam", "None", "Tabung", "Jantan", 1, "hari", "PT Lama", "PCR", "Kandang 1", "Ya", 1}
	for i, value := range row {
		column, _ := excelize.ColumnNumberToName(i + 1)
		if err := workbook.SetCellValue("Sheet1", column+"2", value); err != nil {
			t.Fatal(err)
		}
	}
	legacy := new(bytes.Buffer)
	if err := workbook.Write(legacy); err != nil {
		t.Fatal(err)
	}
	workbook.Close()

	service := &SubmissionService{}
	for name, download := range map[string]func() (*bytes.Buffer, error){
		"plain download": func() (*bytes.Buffer, error) {
			return service.ApplyTestServicesToUploadedTemplate(legacy.Bytes(), nil)
		},
		"dropdown download": func() (*bytes.Buffer, error) {
			return service.ApplyDropdownOptionsToUploadedTemplate(legacy.Bytes(), nil, dto.SampleTemplateDropdownOptions{
				SampleModels: []string{"Serum"},
				Sexes:        []string{"Jantan"},
			})
		},
	} {
		t.Run(name, func(t *testing.T) {
			downloaded, err := download()
			if err != nil {
				t.Fatal(err)
			}
			samples, err := ParseSamplesFromTemplateExcel(bytes.NewReader(downloaded.Bytes()))
			if err != nil {
				t.Fatal(err)
			}
			if len(samples) != 1 || samples[0].LocationSmpl != "Kandang 1" {
				t.Fatalf("legacy location lost: %+v", samples)
			}
			f, err := excelize.OpenReader(bytes.NewReader(downloaded.Bytes()))
			if err != nil {
				t.Fatal(err)
			}
			defer f.Close()
			rows, err := f.GetRows("Sheet1")
			if err != nil {
				t.Fatal(err)
			}
			for _, header := range rows[0] {
				if header == "Provinsi Sampel" {
					t.Fatal("legacy template must not be given region helper columns")
				}
			}
		})
	}
}

func TestSampleRegionWorkbookSavedByExcel(t *testing.T) {
	for env, expected := range map[string]string{
		"SAMPLE_REGION_EXCEL_FILLED_WORKBOOK":  "Lampung, Lampung Selatan, Jati Agung, Fajar Baru",
		"SAMPLE_REGION_EXCEL_CLEARED_WORKBOOK": "",
	} {
		path := os.Getenv(env)
		if path == "" {
			t.Skipf("%s is not set", env)
		}
		f, err := os.Open(path)
		if err != nil {
			t.Fatal(err)
		}
		samples, err := ParseSamplesFromTemplateExcel(f)
		f.Close()
		if err != nil {
			t.Fatalf("%s: %v", env, err)
		}
		if len(samples) != 1 || samples[0].LocationSmpl != expected {
			t.Fatalf("%s: unexpected samples %+v", env, samples)
		}
	}
}

func TestSampleRegionTemplate(t *testing.T) {
	buf, err := GenerateSampleTemplateExcel()
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("generated national template: %d bytes", buf.Len())
	// Optional hand-off to a local Excel smoke test.
	if path := os.Getenv("SAMPLE_REGION_TEST_WORKBOOK"); path != "" {
		if err := os.WriteFile(path, buf.Bytes(), 0600); err != nil {
			t.Fatal(err)
		}
	}
	f, err := excelize.OpenReader(bytes.NewReader(buf.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	const sheet = "SampleTemplate"
	if visible, err := f.GetSheetVisible(sampleRegionSheet); err != nil || visible {
		t.Fatalf("expected hidden catalog, visible=%v err=%v", visible, err)
	}
	validations, err := f.GetDataValidations(sheet)
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]string{
		"P2:P5000": "SIBVETRegionProvinces",
		"Q2:Q5000": `$P2`,
		"R2:R5000": `$P2,"|",$Q2`,
		"S2:S5000": `$P2,"|",$Q2,"|",$R2`,
	}
	for _, validation := range validations {
		if source, ok := want[validation.Sqref]; ok && validation.Type == "list" && strings.Contains(validation.Formula1, source) {
			delete(want, validation.Sqref)
		}
	}
	if len(want) > 0 {
		t.Fatalf("missing or incorrect dropdowns: %v", want)
	}
	if formula, err := f.GetCellFormula(sheet, "M5000"); err != nil || !strings.Contains(formula, "P5000:S5000") {
		t.Fatalf("expected last row formula referencing its own selections, formula=%q err=%v", formula, err)
	}
	catalog, err := loadSampleRegionCatalog()
	if err != nil {
		t.Fatal(err)
	}
	if len(catalog.children[""]) != 38 || len(catalog.parents[1]) != 514 || len(catalog.parents[2]) != 7285 || len(catalog.villages) != 83762 {
		t.Fatal("incomplete national catalog")
	}
	for _, village := range []string{"Sorkam Kanan (12.01.10.1001)", "Sorkam Kanan (12.01.10.2018)"} {
		if _, ok := catalog.villages[strings.ToLower("Sumatera Utara|Tapanuli Tengah|Sorkam Barat|"+village)]; !ok {
			t.Fatalf("expected disambiguated village %s", village)
		}
	}

	for _, tc := range []struct {
		name, value, expected string
	}{
		{"example without a formula cache", "Fajar Baru", "Lampung, Lampung Selatan, Jati Agung, Fajar Baru"},
		{"incomplete selection", "", "lengkapi pilihan"},
		{"stale village after parent change", "Desa dari kecamatan lain", "pilihan wilayah Lokasi Sampel tidak sesuai"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if err := f.SetCellStr(sheet, "S2", tc.value); err != nil {
				t.Fatal(err)
			}
			rows, err := f.GetRows(sheet)
			if err != nil {
				t.Fatal(err)
			}
			headers, _, err := resolveSampleTemplateHeaderMap(rows)
			if err != nil {
				t.Fatal(err)
			}
			location, err := sampleLocationFromRow(f, sheet, 2, rows[1], headers)
			if tc.value == "Fajar Baru" {
				if location != tc.expected || err != nil {
					t.Fatalf("location=%q, err=%v", location, err)
				}
			} else if err == nil || !strings.Contains(err.Error(), tc.expected) {
				t.Fatalf("expected error containing %q, got %v", tc.expected, err)
			}
		})
	}
}
