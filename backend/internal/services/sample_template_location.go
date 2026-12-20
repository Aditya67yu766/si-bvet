package services

import (
	"bufio"
	"bytes"
	"compress/gzip"
	_ "embed"
	"fmt"
	"strings"
	"sync"

	"github.com/xuri/excelize/v2"
)

const sampleRegionSheet = "SampleRegionCatalog"

var sampleRegionHeaders = [...]string{"Provinsi Sampel", "Kabupaten/Kota Sampel", "Kecamatan Sampel", "Desa/Kelurahan Sampel"}
var sampleRegionExample = [...]string{"Lampung", "Lampung Selatan", "Jati Agung", "Fajar Baru"}

//go:embed sample_regions/regions.tsv.gz
var sampleRegionSnapshot []byte

type sampleRegionCatalog struct {
	children map[string][]string // path of parent -> children, in code order
	parents  [3][]string         // parent paths in order, by level
	villages map[string]struct{} // case-insensitive full paths
}

var loadSampleRegionCatalog = sync.OnceValues(func() (*sampleRegionCatalog, error) {
	reader, err := gzip.NewReader(bytes.NewReader(sampleRegionSnapshot))
	if err != nil {
		return nil, err
	}
	defer reader.Close()
	catalog := &sampleRegionCatalog{children: make(map[string][]string), villages: make(map[string]struct{})}
	byCode := make(map[string]string)
	// Include the code only on siblings that have an identical display name.
	counts := make(map[string]int)
	type record struct{ code, parentCode, name string }
	var records []record
	scanner := bufio.NewScanner(reader)
	for scanner.Scan() {
		code, name, ok := strings.Cut(scanner.Text(), "\t")
		if !ok || code == "" || name == "" {
			return nil, fmt.Errorf("invalid sample region record")
		}
		parentCode := ""
		if dot := strings.LastIndexByte(code, '.'); dot >= 0 {
			parentCode = code[:dot]
		}
		counts[parentCode+"|"+strings.ToLower(name)]++
		records = append(records, record{code, parentCode, name})
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	for _, region := range records {
		name := region.name
		if counts[region.parentCode+"|"+strings.ToLower(name)] > 1 {
			name += " (" + region.code + ")"
		}
		parentPath, path := "", name
		if region.parentCode != "" {
			var ok bool
			if parentPath, ok = byCode[region.parentCode]; !ok {
				return nil, fmt.Errorf("missing sample region parent: %s", region.parentCode)
			}
			path = parentPath + "|" + name
		}
		catalog.children[parentPath] = append(catalog.children[parentPath], name)
		level := strings.Count(region.code, ".")
		if level < len(catalog.parents) {
			byCode[region.code] = path
			catalog.parents[level] = append(catalog.parents[level], path)
		} else {
			catalog.villages[strings.ToLower(path)] = struct{}{}
		}
	}
	return catalog, nil
})

func writeSampleRegionCatalog(f *excelize.File) error {
	catalog, err := loadSampleRegionCatalog()
	if err != nil {
		return err
	}
	if _, err := f.NewSheet(sampleRegionSheet); err != nil {
		return err
	}
	if err := f.SetSheetVisible(sampleRegionSheet, false, true); err != nil {
		return err
	}
	// Column A holds display labels. B:C holds the parent lookup.
	// Each parent's children occupy one contiguous range in column A.
	writer, err := f.NewStreamWriter(sampleRegionSheet)
	if err != nil {
		return err
	}
	if err := writer.SetRow("A1", []interface{}{"Nama", "Induk", "Referensi"}); err != nil {
		return err
	}
	parents := []string{""}
	for _, level := range catalog.parents {
		parents = append(parents, level...)
	}
	row := 2
	type lookup struct{ parent, address string }
	lookups := make([]lookup, 0, len(parents)-1)
	for _, parent := range parents {
		children := catalog.children[parent]
		if len(children) == 0 {
			continue
		}
		address := fmt.Sprintf("'%s'!$A$%d:$A$%d", sampleRegionSheet, row, row+len(children)-1)
		if parent == "" {
			if err := f.SetDefinedName(&excelize.DefinedName{Name: "SIBVETRegionProvinces", RefersTo: address}); err != nil {
				return err
			}
		} else {
			lookups = append(lookups, lookup{parent, address})
		}
		row += len(children)
	}
	row = 2
	for _, parent := range parents {
		for _, child := range catalog.children[parent] {
			values := []interface{}{child}
			if index := row - 2; index < len(lookups) {
				values = append(values, lookups[index].parent, lookups[index].address)
			}
			if err := writer.SetRow(fmt.Sprintf("A%d", row), values); err != nil {
				return err
			}
			row++
		}
	}
	if err := writer.Flush(); err != nil {
		return err
	}
	if err := f.SetDefinedName(&excelize.DefinedName{Name: "SIBVETRegionLookup", RefersTo: fmt.Sprintf("'%s'!$B$2:$C$%d", sampleRegionSheet, len(lookups)+1)}); err != nil {
		return err
	}
	return f.SetDefinedName(&excelize.DefinedName{Name: "SIBVETRegionEmpty", RefersTo: fmt.Sprintf("'%s'!$A$%d", sampleRegionSheet, row)})
}

func addSampleRegionFields(f *excelize.File, sheet string, headers []string, locationColumn int) error {
	const lastRow = 5000
	columns := make([]string, len(sampleRegionHeaders))
	for i := range columns {
		var err error
		columns[i], err = excelize.ColumnNumberToName(len(headers) - len(columns) + i + 1)
		if err != nil {
			return err
		}
		if err := f.SetCellStr(sheet, columns[i]+"2", sampleRegionExample[i]); err != nil {
			return err
		}
	}
	lookup := func(refs []string) string {
		key := refs[0]
		if len(refs) > 1 {
			key = `CONCATENATE(` + strings.Join(refs, `,"|",`) + `)`
		}
		return `INDIRECT(IFERROR(VLOOKUP(` + key + `,SIBVETRegionLookup,2,FALSE),"SIBVETRegionEmpty"))`
	}
	for i, column := range columns {
		formula := "SIBVETRegionProvinces"
		if i > 0 {
			refs := make([]string, i)
			for j := range refs {
				refs[j] = "$" + columns[j] + "2"
			}
			formula = lookup(refs)
		}
		validation := excelize.NewDataValidation(true)
		validation.Sqref = fmt.Sprintf("%s2:%s%d", column, column, lastRow)
		validation.SetSqrefDropList(formula)
		validation.SetInput(sampleRegionHeaders[i], "Pilih dari kiri ke kanan. Jika pilihan induk berubah, kosongkan dan pilih ulang kolom setelahnya.")
		validation.SetError(excelize.DataValidationErrorStyleStop, "Wilayah tidak valid", "Pilih wilayah dari daftar untuk induk pada baris ini.")
		validation.ShowInputMessage, validation.ShowErrorMessage = true, true
		if err := f.AddDataValidation(sheet, validation); err != nil {
			return err
		}
	}
	for row := 2; row <= lastRow; row++ {
		refs := make([]string, len(columns))
		for i, column := range columns {
			refs[i] = fmt.Sprintf("%s%d", column, row)
		}
		selection := refs[0] + ":" + refs[len(refs)-1]
		formula := fmt.Sprintf(`IF(COUNTA(%s)=0,"",IF(COUNTBLANK(%s)>0,"Lengkapi pilihan wilayah",IF(SUMPRODUCT(--(%s=%s))=1,%s,"Periksa pilihan wilayah")))`,
			selection, selection, lookup(refs[:len(refs)-1]), refs[len(refs)-1], strings.Join(refs, `&", "&`))
		cell, err := excelize.CoordinatesToCellName(locationColumn, row)
		if err != nil {
			return err
		}
		if err := f.SetCellFormula(sheet, cell, formula); err != nil {
			return err
		}
	}
	return writeSampleRegionCatalog(f)
}

func sampleLocationFromRow(f *excelize.File, sheet string, rowNumber int, row []string, headerMap map[string]int) (string, error) {
	parts := make([]string, len(sampleRegionHeaders))
	for i, header := range sampleRegionHeaders {
		parts[i] = getCellValueByHeader(row, headerMap, []string{header})
	}
	if strings.Join(parts, "") == "" {
		aliases := []string{"locationsmpl", "lokasisampel", "lokasipengambilan"}
		manual := getCellValueByHeader(row, headerMap, aliases)
		if manual == "" {
			return "", nil
		}
		index, ok := findHeaderIndex(headerMap, aliases)
		if !ok {
			return manual, nil
		}
		cell, err := excelize.CoordinatesToCellName(index+1, rowNumber)
		if err != nil {
			return "", err
		}
		formula, err := f.GetCellFormula(sheet, cell)
		if err != nil || strings.Contains(formula, "SIBVETRegionLookup") {
			return "", err
		}
		return manual, nil
	}
	for _, part := range parts {
		if part == "" || strings.Contains(part, "|") {
			return "", fmt.Errorf("lengkapi pilihan provinsi, kabupaten/kota, kecamatan, dan desa/kelurahan pada Lokasi Sampel")
		}
	}
	catalog, err := loadSampleRegionCatalog()
	if err != nil {
		return "", err
	}
	if _, ok := catalog.villages[strings.ToLower(strings.Join(parts, "|"))]; !ok {
		return "", fmt.Errorf("pilihan wilayah Lokasi Sampel tidak sesuai; pilih ulang dari provinsi hingga desa/kelurahan")
	}
	return strings.Join(parts, ", "), nil
}
