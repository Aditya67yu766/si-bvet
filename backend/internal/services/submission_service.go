package services

import (
	"bytes"
	_ "embed"
	"errors"
	"fmt"
	"io"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"

	"si-bvet/internal/dto"
	"si-bvet/internal/models"
	"si-bvet/internal/repositories"

	"github.com/xuri/excelize/v2"
	"gorm.io/gorm"
)

// exportTemplateBytes is the exact workbook supplied for the sample export.
// Keeping it embedded makes exports identical in every environment.
//
//go:embed PR187101262276.xlsx
var exportTemplateBytes []byte

type SubmissionServiceInterface interface {
	Create(userID uint, req dto.SubmissionRequest) (models.Submission, error)
	GetSubmissionsByUser(userID uint) ([]models.Submission, error)
	GetSubmissionByID(submissionID uint) (models.Submission, error)
	GetSubmissionByIDForUser(submissionID uint, userID uint) (models.Submission, error)
	GetDraft(userID uint) (models.SubmissionDraft, error)
	SaveDraft(userID uint, payload string) (models.SubmissionDraft, error)
	DeleteDraft(userID uint) error
	GetByUserPaginated(userID uint, page int, perPage int) ([]models.Submission, int64, error)
	GetAll() ([]models.Submission, error)
	GetAllPaginated(page int, perPage int) ([]models.Submission, int64, error)
	Approve(id uint) error
	Reject(id uint) error
	Update(submissionID uint, userID uint, req dto.UpdateSubmissionRequest) error
	GetTrackingTimeline(submissionID uint, userID uint) (dto.SubmissionTrackingTimelineResponse, error)
	GetSampleTemplate() (*bytes.Buffer, error)
	GetSampleTemplateWithTestServices(testServiceIDs []uint) (*bytes.Buffer, error)
	GetSampleTemplateWithDropdownOptions(testServiceIDs []uint, options dto.SampleTemplateDropdownOptions) (*bytes.Buffer, error)
	ApplyTestServicesToUploadedTemplate(templateBytes []byte, testServiceIDs []uint) (*bytes.Buffer, error) // NEW
	ApplyDropdownOptionsToUploadedTemplate(templateBytes []byte, testServiceIDs []uint, options dto.SampleTemplateDropdownOptions) (*bytes.Buffer, error)
	GetUploadedSampleTemplate() (*models.SubmissionSampleTemplate, error)
	SaveUploadedSampleTemplate(userID uint, filePath string, fileName string) error
	ImportSamplesFromTemplate(submissionID uint, file io.Reader) (dto.SampleTemplateImportResponse, error)
}

type SubmissionService struct{}

func NewSubmissionService() SubmissionServiceInterface {
	return &SubmissionService{}
}

func (s *SubmissionService) Create(userID uint, req dto.SubmissionRequest) (models.Submission, error) {
	id, err := CreateSubmissionWithSamplesAndTests(userID, req)
	if err != nil {
		return models.Submission{}, err
	}

	submission, err := repositories.GetSubmissionByIDWithRelations(id)
	if err != nil {
		return models.Submission{}, err
	}

	return submission, nil
}

func (s *SubmissionService) GetSubmissionsByUser(userID uint) ([]models.Submission, error) {
	return GetSubmissionsByUser(userID)
}

func (s *SubmissionService) GetByUserPaginated(userID uint, page int, perPage int) ([]models.Submission, int64, error) {
	return repositories.GetSubmissionsByUserPaginated(userID, page, perPage)
}

func (s *SubmissionService) GetAll() ([]models.Submission, error) {
	return GetAllSubmissions()
}

func (s *SubmissionService) GetSubmissionByID(submissionID uint) (models.Submission, error) {
	return repositories.GetSubmissionByIDWithRelations(submissionID)
}

func (s *SubmissionService) GetSubmissionByIDForUser(submissionID uint, userID uint) (models.Submission, error) {
	submission, err := repositories.GetSubmissionByIDForUser(submissionID, userID)
	if err != nil {
		return models.Submission{}, err
	}

	if submission.UserID != userID {
		return models.Submission{}, errors.New("unauthorized")
	}

	return submission, nil
}

func (s *SubmissionService) GetDraft(userID uint) (models.SubmissionDraft, error) {
	return repositories.GetSubmissionDraftByUser(userID)
}

func (s *SubmissionService) SaveDraft(userID uint, payload string) (models.SubmissionDraft, error) {
	return repositories.SaveSubmissionDraft(userID, payload)
}

func (s *SubmissionService) DeleteDraft(userID uint) error {
	return repositories.DeleteSubmissionDraft(userID)
}

func (s *SubmissionService) GetAllPaginated(page int, perPage int) ([]models.Submission, int64, error) {
	return repositories.GetAllSubmissionsPaginated(page, perPage)
}

func (s *SubmissionService) Approve(id uint) error {
	return ApproveSubmission(id)
}

func (s *SubmissionService) Reject(id uint) error {
	return RejectSubmission(id)
}

func (s *SubmissionService) Update(submissionID uint, userID uint, req dto.UpdateSubmissionRequest) error {
	return UpdateSubmissionWithSamplesAndTests(submissionID, userID, req)
}

func (s *SubmissionService) GetTrackingTimeline(submissionID uint, userID uint) (dto.SubmissionTrackingTimelineResponse, error) {
	return GetSubmissionTrackingTimeline(submissionID, userID)
}

func (s *SubmissionService) GetSampleTemplate() (*bytes.Buffer, error) {
	return GenerateSampleTemplateExcel()
}

func (s *SubmissionService) resolveOrderedTestServices(testServiceIDs []uint) ([]models.TestService, error) {
	if len(testServiceIDs) == 0 {
		return nil, nil
	}

	testServices, err := repositories.GetTestServicesByIDs(testServiceIDs)
	if err != nil {
		return nil, err
	}

	serviceMap := make(map[uint]models.TestService, len(testServices))
	for _, service := range testServices {
		serviceMap[service.ID] = service
	}

	orderedServices := make([]models.TestService, 0, len(testServiceIDs))
	for _, id := range testServiceIDs {
		service, ok := serviceMap[id]
		if !ok {
			return nil, fmt.Errorf("test service with id %d not found", id)
		}
		orderedServices = append(orderedServices, service)
	}

	return orderedServices, nil
}

func (s *SubmissionService) GetSampleTemplateWithTestServices(testServiceIDs []uint) (*bytes.Buffer, error) {
	if len(testServiceIDs) == 0 {
		return GenerateSampleTemplateExcel()
	}

	orderedServices, err := s.resolveOrderedTestServices(testServiceIDs)
	if err != nil {
		return nil, err
	}

	return GenerateSampleTemplateExcelWithTestServices(orderedServices)
}

func (s *SubmissionService) GetSampleTemplateWithDropdownOptions(
	testServiceIDs []uint,
	options dto.SampleTemplateDropdownOptions,
) (*bytes.Buffer, error) {
	orderedServices, err := s.resolveOrderedTestServices(testServiceIDs)
	if err != nil {
		return nil, err
	}
	return GenerateSampleTemplateExcelWithDropdownOptions(orderedServices, options)
}

func (s *SubmissionService) ApplyTestServicesToUploadedTemplate(templateBytes []byte, testServiceIDs []uint) (*bytes.Buffer, error) {
	if len(templateBytes) == 0 {
		return nil, errors.New("uploaded template is empty")
	}

	template, err := removeUnusedSampleTemplateColumns(templateBytes)
	if err != nil {
		return nil, err
	}

	if len(testServiceIDs) == 0 {
		return formatUploadedSampleTemplate(template.Bytes())
	}

	orderedServices, err := s.resolveOrderedTestServices(testServiceIDs)
	if err != nil {
		return nil, err
	}

	return InjectTestServiceDropdownIntoTemplate(template.Bytes(), orderedServices)
}

func (s *SubmissionService) ApplyDropdownOptionsToUploadedTemplate(
	templateBytes []byte,
	testServiceIDs []uint,
	options dto.SampleTemplateDropdownOptions,
) (*bytes.Buffer, error) {
	template, err := s.ApplyTestServicesToUploadedTemplate(templateBytes, testServiceIDs)
	if err != nil {
		return nil, err
	}
	return InjectSampleTemplateSystemDropdowns(template.Bytes(), options)
}

func removeUnusedSampleTemplateColumns(templateBytes []byte) (*bytes.Buffer, error) {
	workbook, err := excelize.OpenReader(bytes.NewReader(templateBytes))
	if err != nil {
		return nil, errors.New("failed to read uploaded template excel")
	}

	changed := false
	for _, sheet := range workbook.GetSheetList() {
		rows, err := workbook.GetRows(sheet)
		if err != nil {
			return nil, err
		}
		headerMap, _, err := resolveSampleTemplateHeaderMap(rows)
		if err != nil {
			continue
		}

		columns := make([]int, 0, 4)
		for _, aliases := range [][]string{
			{"productiondate", "production date", "tanggalproduksi"},
			{"expireddate", "expired date", "tanggalkedaluwarsa", "tanggalkadaluarsa"},
			{"volume"},
			{"locationtype", "location type", "jenis lokasi", "jenislokasi"},
		} {
			if column, ok := findHeaderIndex(headerMap, aliases); ok {
				columns = append(columns, column)
			}
		}
		if len(columns) == 0 {
			continue
		}
		sort.Sort(sort.Reverse(sort.IntSlice(columns)))

		for _, column := range columns {
			columnName, err := excelize.ColumnNumberToName(column + 1)
			if err != nil {
				return nil, err
			}
			if err := workbook.RemoveCol(sheet, columnName); err != nil {
				return nil, err
			}
		}
		changed = true
	}

	if !changed {
		return bytes.NewBuffer(templateBytes), nil
	}

	cleanedTemplate := new(bytes.Buffer)
	if err := workbook.Write(cleanedTemplate); err != nil {
		return nil, err
	}
	return cleanedTemplate, nil
}

func InjectTestServiceDropdownIntoTemplate(templateBytes []byte, testServices []models.TestService) (*bytes.Buffer, error) {
	if len(templateBytes) == 0 {
		return nil, errors.New("template bytes are empty")
	}
	if len(testServices) == 0 {
		return bytes.NewBuffer(templateBytes), nil
	}

	f, err := excelize.OpenReader(bytes.NewReader(templateBytes))
	if err != nil {
		return nil, errors.New("failed to read uploaded template excel")
	}

	sheetName, headerRowIdx, testServiceColIdx, err := findSampleTemplateSheetAndTestServiceColumn(f)
	if err != nil {
		return nil, err
	}

	colName, err := excelize.ColumnNumberToName(testServiceColIdx + 1)
	if err != nil {
		return nil, err
	}
	if err := addSelectedTestServiceDropdown(f, sheetName, colName, headerRowIdx, testServices); err != nil {
		return nil, err
	}
	rows, err := f.GetRows(sheetName)
	if err != nil {
		return nil, err
	}
	if err := formatSampleTemplateWorksheet(f, sheetName, headerRowIdx, rows[headerRowIdx], false); err != nil {
		return nil, err
	}

	buf := new(bytes.Buffer)
	if err := f.Write(buf); err != nil {
		return nil, err
	}
	return buf, nil
}

const (
	testServiceCatalogSheet = "TestServiceCatalog"
	testServiceOptionsName  = "SIBVETSelectedTestServices"
)

func addSelectedTestServiceDropdown(
	f *excelize.File,
	sheetName, columnName string,
	headerRowIdx int,
	testServices []models.TestService,
) error {
	sheetIdx, err := f.GetSheetIndex(testServiceCatalogSheet)
	if err != nil {
		return err
	}
	if sheetIdx == -1 {
		if _, err := f.NewSheet(testServiceCatalogSheet); err != nil {
			return err
		}
	} else {
		rows, err := f.GetRows(testServiceCatalogSheet)
		if err != nil {
			return err
		}
		for rowIndex, row := range rows {
			for columnIndex := 1; columnIndex <= len(row); columnIndex++ {
				cell, err := excelize.CoordinatesToCellName(columnIndex, rowIndex+1)
				if err != nil {
					return err
				}
				if err := f.SetCellValue(testServiceCatalogSheet, cell, ""); err != nil {
					return err
				}
			}
		}
	}

	for cell, value := range map[string]string{
		"A1": "test_service_id",
		"B1": "test_name",
		"C1": "display_label",
	} {
		if err := f.SetCellValue(testServiceCatalogSheet, cell, value); err != nil {
			return err
		}
	}
	for idx, service := range testServices {
		row := idx + 2
		if err := f.SetCellValue(testServiceCatalogSheet, fmt.Sprintf("A%d", row), service.ID); err != nil {
			return err
		}
		if err := f.SetCellValue(testServiceCatalogSheet, fmt.Sprintf("B%d", row), service.TestName); err != nil {
			return err
		}
		if err := f.SetCellValue(testServiceCatalogSheet, fmt.Sprintf("C%d", row), fmt.Sprintf("%d - %s", service.ID, service.TestName)); err != nil {
			return err
		}
	}
	if err := f.SetSheetVisible(testServiceCatalogSheet, false, true); err != nil {
		return err
	}

	for _, definedName := range f.GetDefinedName() {
		if definedName.Name != testServiceOptionsName {
			continue
		}
		scope := definedName.Scope
		if scope == "Workbook" {
			scope = ""
		}
		if err := f.DeleteDefinedName(&excelize.DefinedName{Name: definedName.Name, Scope: scope}); err != nil {
			return err
		}
	}
	if err := f.SetDefinedName(&excelize.DefinedName{
		Name:     testServiceOptionsName,
		RefersTo: fmt.Sprintf("'%s'!$C$2:$C$%d", testServiceCatalogSheet, len(testServices)+1),
	}); err != nil {
		return err
	}

	startRow := headerRowIdx + 2
	validationRange := fmt.Sprintf("%s%d:%s5000", columnName, startRow, columnName)
	if err := removeOverlappingColumnValidations(f, sheetName, columnName, startRow, 5000); err != nil {
		return err
	}
	dv := excelize.NewDataValidation(true)
	dv.Sqref = validationRange
	dv.SetSqrefDropList(testServiceOptionsName)
	dv.SetInput("Jenis Uji", "Pilih jenis uji dari daftar yang tersedia.")
	dv.SetError(excelize.DataValidationErrorStyleStop, "Jenis uji tidak valid", "Pilih jenis uji dari daftar yang tersedia.")
	dv.ShowInputMessage = true
	dv.ShowErrorMessage = true
	return f.AddDataValidation(sheetName, dv)
}

func removeOverlappingColumnValidations(f *excelize.File, sheetName, columnName string, startRow, endRow int) error {
	validations, err := f.GetDataValidations(sheetName)
	if err != nil {
		return err
	}
	columnNumber, err := excelize.ColumnNameToNumber(columnName)
	if err != nil {
		return err
	}
	for _, validation := range validations {
		if !validationOverlapsColumn(validation.Sqref, columnNumber, startRow, endRow) {
			continue
		}
		if err := f.DeleteDataValidation(sheetName, validation.Sqref); err != nil {
			return err
		}
	}
	return nil
}

func validationOverlapsColumn(sqref string, columnNumber, startRow, endRow int) bool {
	for _, cellRange := range strings.Fields(sqref) {
		bounds := strings.SplitN(strings.ReplaceAll(cellRange, "$", ""), ":", 2)
		if len(bounds) == 1 {
			bounds = append(bounds, bounds[0])
		}
		startColumn, firstRow, err := excelize.CellNameToCoordinates(bounds[0])
		if err != nil {
			continue
		}
		endColumn, lastRow, err := excelize.CellNameToCoordinates(bounds[1])
		if err != nil {
			continue
		}
		if startColumn <= columnNumber && columnNumber <= endColumn &&
			firstRow <= endRow && lastRow >= startRow {
			return true
		}
	}
	return false
}

func formatUploadedSampleTemplate(templateBytes []byte) (*bytes.Buffer, error) {
	f, err := excelize.OpenReader(bytes.NewReader(templateBytes))
	if err != nil {
		return nil, errors.New("failed to read uploaded template excel")
	}
	formatted := false
	for _, sheetName := range f.GetSheetList() {
		rows, err := f.GetRows(sheetName)
		if err != nil || len(rows) == 0 {
			continue
		}
		_, headerRowIdx, err := resolveSampleTemplateHeaderMap(rows)
		if err != nil {
			continue
		}
		if err := formatSampleTemplateWorksheet(f, sheetName, headerRowIdx, rows[headerRowIdx], false); err != nil {
			return nil, err
		}
		formatted = true
		break
	}
	if !formatted {
		return bytes.NewBuffer(templateBytes), nil
	}
	buffer := new(bytes.Buffer)
	if err := f.Write(buffer); err != nil {
		return nil, err
	}
	return buffer, nil
}

const sampleTemplateDataRowLimit = 1000

func formatSampleTemplateWorksheet(f *excelize.File, sheetName string, headerRowIdx int, headers []string, formatExampleRow bool) error {
	firstColumn, lastColumn := 0, 0
	for index, header := range headers {
		if strings.TrimSpace(header) == "" {
			continue
		}
		if firstColumn == 0 {
			firstColumn = index + 1
		}
		lastColumn = index + 1
	}
	if lastColumn == 0 {
		return errors.New("sample template header row is empty")
	}

	// Tampilan tabel mengikuti acuan samples master: header abu-biru muda,
	// teks hitam tebal, dan garis tipis hitam di seluruh sel.
	thinBorders := []excelize.Border{
		{Type: "left", Color: "000000", Style: 1},
		{Type: "right", Color: "000000", Style: 1},
		{Type: "top", Color: "000000", Style: 1},
		{Type: "bottom", Color: "000000", Style: 1},
	}
	headerStyle, err := f.NewStyle(&excelize.Style{
		Font:   &excelize.Font{Bold: true, Size: 11, Color: "000000"},
		Fill:   excelize.Fill{Type: "pattern", Color: []string{"BEC7DC"}, Pattern: 1},
		Border: thinBorders,
	})
	if err != nil {
		return err
	}

	firstColumnName, err := excelize.ColumnNumberToName(firstColumn)
	if err != nil {
		return err
	}
	lastColumnName, err := excelize.ColumnNumberToName(lastColumn)
	if err != nil {
		return err
	}
	headerRow := headerRowIdx + 1
	headerStartCell := fmt.Sprintf("%s%d", firstColumnName, headerRow)
	headerEndCell := fmt.Sprintf("%s%d", lastColumnName, headerRow)
	if err := f.SetCellStyle(sheetName, headerStartCell, headerEndCell, headerStyle); err != nil {
		return err
	}

	for column := firstColumn; column <= lastColumn; column++ {
		header := ""
		if column-1 < len(headers) {
			header = headers[column-1]
		}
		columnName, err := excelize.ColumnNumberToName(column)
		if err != nil {
			return err
		}
		if err := f.SetColWidth(sheetName, columnName, columnName, sampleTemplateColumnWidth(header)); err != nil {
			return err
		}
	}
	if err := f.SetPanes(sheetName, &excelize.Panes{
		Freeze:      true,
		YSplit:      headerRow,
		TopLeftCell: fmt.Sprintf("%s%d", firstColumnName, headerRow+1),
		ActivePane:  "bottomLeft",
	}); err != nil {
		return err
	}

	// Border tabel hanya diterapkan pada template yang kita buat sendiri, agar
	// format kustom pada template unggahan pengguna tidak tertimpa.
	if !formatExampleRow {
		return nil
	}

	rows, err := f.GetRows(sheetName)
	if err != nil {
		return err
	}
	lastDataRow := sampleTemplateDataRowLimit
	if len(rows) > lastDataRow {
		lastDataRow = len(rows)
	}
	if lastDataRow <= headerRow {
		return nil
	}
	bodyStyle, err := f.NewStyle(&excelize.Style{
		Font:   &excelize.Font{Size: 11, Color: "000000"},
		Border: thinBorders,
	})
	if err != nil {
		return err
	}
	bodyStartCell := fmt.Sprintf("%s%d", firstColumnName, headerRow+1)
	bodyEndCell := fmt.Sprintf("%s%d", lastColumnName, lastDataRow)
	return f.SetCellStyle(sheetName, bodyStartCell, bodyEndCell, bodyStyle)
}

func sampleTemplateColumnWidth(header string) float64 {
	switch normalizeHeader(header) {
	case "kodesampel", "samplecodecust", "samplecodecustomer":
		return 14
	case "modelsampel", "samplemodel":
		return 11.71
	case "specimengroup":
		return 17.57
	case "specimen", "specimentype":
		return 10.57
	case "hewanspecies", "species":
		return 18.71
	case "pengawet", "preservative":
		return 10.57
	case "kemasan", "packaging":
		return 10.14
	case "volume":
		return 14
	case "jeniskelamin", "sex":
		return 16.43
	case "umur", "age":
		return 5.86
	case "unitumur", "unitage":
		return 11.71
	case "pemilikhewan", "owner":
		return 19.57
	case "jenisuji", "testtype", "testserviceid":
		return 20
	case "jenislokasi", "locationtype":
		return 16.43
	case "lokasisampel", "locationsmpl":
		return 48
	case "telahdivaksin", "isvaccinated":
		return 17.57
	case "totalsampel", "totalsample":
		return 11.71
	default:
		width := float64(len([]rune(strings.TrimSpace(header))))*1.1 + 4
		if width < 14 {
			return 14
		}
		if width > 32 {
			return 32
		}
		return width
	}
}

func findSampleTemplateSheetAndTestServiceColumn(f *excelize.File) (string, int, int, error) {
	jenisUjiAliases := []string{
		"jenis uji", "jenisuji",
		"testserviceid", "test service id",
		"testserviceids", "test service ids",
		"testtype", "test type", "tipepengujian",
	}

	for _, sheet := range f.GetSheetList() {
		rows, err := f.GetRows(sheet)
		if err != nil || len(rows) == 0 {
			continue
		}

		headerMap, headerRowIdx, err := resolveSampleTemplateHeaderMap(rows)
		if err != nil {
			continue
		}

		colIdx, ok := findHeaderIndex(headerMap, jenisUjiAliases)
		if !ok {
			continue
		}

		return sheet, headerRowIdx, colIdx, nil
	}

	return "", 0, 0, errors.New("column 'Jenis Uji' not found in uploaded template")
}

const sampleDropdownCatalogSheet = "SampleDropdownCatalog"

func InjectSampleTemplateSystemDropdowns(
	templateBytes []byte,
	options dto.SampleTemplateDropdownOptions,
) (*bytes.Buffer, error) {
	options, err := normalizeSampleTemplateDropdownOptions(options)
	if err != nil {
		return nil, err
	}
	if !hasSampleTemplateDropdownOptions(options) {
		return bytes.NewBuffer(templateBytes), nil
	}

	f, err := excelize.OpenReader(bytes.NewReader(templateBytes))
	if err != nil {
		return nil, errors.New("failed to read sample template excel")
	}
	defer f.Close()
	sheetName, headerRowIdx, _, err := findSampleTemplateSheetAndTestServiceColumn(f)
	if err != nil {
		return nil, err
	}
	rows, err := f.GetRows(sheetName)
	if err != nil {
		return nil, err
	}
	headerMap := make(map[string]int, len(rows[headerRowIdx]))
	for index, header := range rows[headerRowIdx] {
		headerMap[normalizeHeader(header)] = index
	}

	catalogIndex, err := f.GetSheetIndex(sampleDropdownCatalogSheet)
	if err != nil {
		return nil, err
	}
	if catalogIndex == -1 {
		if _, err := f.NewSheet(sampleDropdownCatalogSheet); err != nil {
			return nil, err
		}
	} else {
		catalogRows, err := f.GetRows(sampleDropdownCatalogSheet)
		if err != nil {
			return nil, err
		}
		for rowIndex, row := range catalogRows {
			for columnIndex := range row {
				cell, err := excelize.CoordinatesToCellName(columnIndex+1, rowIndex+1)
				if err != nil {
					return nil, err
				}
				if err := f.SetCellValue(sampleDropdownCatalogSheet, cell, ""); err != nil {
					return nil, err
				}
			}
		}
	}

	for _, definedName := range f.GetDefinedName() {
		if !strings.HasPrefix(definedName.Name, "SIBVETSample") &&
			!strings.HasPrefix(definedName.Name, "SIBVETSpecimen") &&
			!strings.HasPrefix(definedName.Name, "SIBVETAnimals") &&
			!strings.HasPrefix(definedName.Name, "SIBVETPreservatives") &&
			!strings.HasPrefix(definedName.Name, "SIBVETPackagings") &&
			!strings.HasPrefix(definedName.Name, "SIBVETSexes") &&
			!strings.HasPrefix(definedName.Name, "SIBVETUnitAges") &&
			!strings.HasPrefix(definedName.Name, "SIBVETVaccinated") &&
			!strings.HasPrefix(definedName.Name, "SIBVETLocationTypes") {
			continue
		}
		scope := definedName.Scope
		if scope == "Workbook" {
			scope = ""
		}
		if err := f.DeleteDefinedName(&excelize.DefinedName{Name: definedName.Name, Scope: scope}); err != nil {
			return nil, err
		}
	}

	optionColumns := []struct {
		header string
		name   string
		values []string
	}{
		{header: "sample_models", name: "SIBVETSampleModels", values: options.SampleModels},
		{header: "specimen_groups", name: "SIBVETSpecimenGroups", values: options.SpecimenGroups},
		{header: "preservatives", name: "SIBVETPreservatives", values: options.Preservatives},
		{header: "packagings", name: "SIBVETPackagings", values: options.Packagings},
		{header: "sexes", name: "SIBVETSexes", values: options.Sexes},
		{header: "unit_ages", name: "SIBVETUnitAges", values: options.UnitAges},
		{header: "vaccinated", name: "SIBVETVaccinated", values: options.Vaccinated},
		{header: "location_types", name: "SIBVETLocationTypes", values: options.LocationTypes},
	}
	columnIndex := 1
	for _, optionColumn := range optionColumns {
		columnName, err := excelize.ColumnNumberToName(columnIndex)
		if err != nil {
			return nil, err
		}
		if err := writeSampleTemplateOptionColumn(f, columnName, optionColumn.header, optionColumn.name, optionColumn.values); err != nil {
			return nil, err
		}
		columnIndex++
	}

	hasSpecimens := false
	hasSpecies := false
	for groupIndex, groupName := range options.SpecimenGroups {
		specimens := options.SpecimensByGroup[groupName]
		species := options.SpeciesByGroup[groupName]
		hasSpecimens = hasSpecimens || len(specimens) > 0
		hasSpecies = hasSpecies || len(species) > 0

		specimenColumn, err := excelize.ColumnNumberToName(columnIndex)
		if err != nil {
			return nil, err
		}
		specimenValues := specimens
		if len(specimenValues) == 0 {
			specimenValues = []string{""}
		}
		if err := writeSampleTemplateOptionColumn(
			f,
			specimenColumn,
			fmt.Sprintf("specimens_%d", groupIndex+1),
			fmt.Sprintf("SIBVETSpecimens%d", groupIndex+1),
			specimenValues,
		); err != nil {
			return nil, err
		}
		columnIndex++

		speciesColumn, err := excelize.ColumnNumberToName(columnIndex)
		if err != nil {
			return nil, err
		}
		speciesValues := species
		if len(speciesValues) == 0 {
			speciesValues = []string{""}
		}
		if err := writeSampleTemplateOptionColumn(
			f,
			speciesColumn,
			fmt.Sprintf("species_%d", groupIndex+1),
			fmt.Sprintf("SIBVETAnimals%d", groupIndex+1),
			speciesValues,
		); err != nil {
			return nil, err
		}
		columnIndex++
	}
	if err := f.SetSheetVisible(sampleDropdownCatalogSheet, false, true); err != nil {
		return nil, err
	}

	directDropdowns := []struct {
		aliases []string
		name    string
		title   string
	}{
		{aliases: []string{"modelsampel", "samplemodel"}, name: "SIBVETSampleModels", title: "Model Sampel"},
		{aliases: []string{"specimengroup", "kelompokspesimen"}, name: "SIBVETSpecimenGroups", title: "Specimen Group"},
		{aliases: []string{"preservative", "pengawet"}, name: "SIBVETPreservatives", title: "Pengawet"},
		{aliases: []string{"packaging", "kemasan"}, name: "SIBVETPackagings", title: "Kemasan"},
		{aliases: []string{"sex", "jeniskelamin"}, name: "SIBVETSexes", title: "Jenis Kelamin"},
		{aliases: []string{"unitage", "unitumur", "satuanumur"}, name: "SIBVETUnitAges", title: "Unit Umur"},
		{aliases: []string{"isvaccinated", "telahdivaksin", "vaksinasi"}, name: "SIBVETVaccinated", title: "Telah Divaksin"},
		{aliases: []string{"locationtype", "jenislokasi"}, name: "SIBVETLocationTypes", title: "Jenis Lokasi"},
	}
	availableDropdowns := map[string]bool{
		"SIBVETSampleModels":   len(options.SampleModels) > 0,
		"SIBVETSpecimenGroups": len(options.SpecimenGroups) > 0,
		"SIBVETPreservatives":  len(options.Preservatives) > 0,
		"SIBVETPackagings":     len(options.Packagings) > 0,
		"SIBVETSexes":          len(options.Sexes) > 0,
		"SIBVETUnitAges":       len(options.UnitAges) > 0,
		"SIBVETVaccinated":     len(options.Vaccinated) > 0,
		"SIBVETLocationTypes":  len(options.LocationTypes) > 0,
	}
	for _, dropdown := range directDropdowns {
		if !availableDropdowns[dropdown.name] {
			continue
		}
		if _, ok := findHeaderIndex(headerMap, dropdown.aliases); !ok {
			continue
		}
		if err := addSampleTemplateDropdownValidation(f, sheetName, headerRowIdx, headerMap, dropdown.aliases, dropdown.name, dropdown.title); err != nil {
			return nil, err
		}
	}

	specimenGroupColumn, hasSpecimenGroupColumn := findHeaderIndex(headerMap, []string{"specimengroup", "kelompokspesimen"})
	if hasSpecimens && len(options.SpecimenGroups) > 0 && hasSpecimenGroupColumn {
		groupColumnName, err := excelize.ColumnNumberToName(specimenGroupColumn + 1)
		if err != nil {
			return nil, err
		}
		formula := fmt.Sprintf(`=INDIRECT(CONCATENATE("SIBVETSpecimens",MATCH($%s%d,SIBVETSpecimenGroups,0)))`, groupColumnName, headerRowIdx+2)
		if err := addSampleTemplateDropdownValidation(f, sheetName, headerRowIdx, headerMap, []string{"specimen", "specimentype"}, formula, "Specimen"); err != nil {
			return nil, err
		}
	}
	if hasSpecies && len(options.SpecimenGroups) > 0 && hasSpecimenGroupColumn {
		groupColumnName, err := excelize.ColumnNumberToName(specimenGroupColumn + 1)
		if err != nil {
			return nil, err
		}
		formula := fmt.Sprintf(`=INDIRECT(CONCATENATE("SIBVETAnimals",MATCH($%s%d,SIBVETSpecimenGroups,0)))`, groupColumnName, headerRowIdx+2)
		if err := addSampleTemplateDropdownValidation(f, sheetName, headerRowIdx, headerMap, []string{"species", "hewanspecies"}, formula, "Hewan / Species"); err != nil {
			return nil, err
		}
	}

	for _, aliases := range [][]string{
		{"samplecodecust", "samplecodecustomer", "samplecode", "kodesampel"},
		{"age", "umur"},
		{"owner", "pemilikhewan", "pemilik"},
		{"totalsample", "totalsampel", "jumlahsampel"},
		// Hasil lokasi tetap satu sel; dropdown wilayah ada di kolom bantuan.
		{"locationsmpl", "lokasisampel", "lokasipengambilan"},
	} {
		columnIndex, ok := findHeaderIndex(headerMap, aliases)
		if !ok {
			continue
		}
		columnName, err := excelize.ColumnNumberToName(columnIndex + 1)
		if err != nil {
			return nil, err
		}
		if err := removeOverlappingColumnValidations(f, sheetName, columnName, headerRowIdx+2, 5000); err != nil {
			return nil, err
		}
	}

	buf := new(bytes.Buffer)
	if err := f.Write(buf); err != nil {
		return nil, err
	}
	return buf, nil
}

func normalizeSampleTemplateDropdownOptions(options dto.SampleTemplateDropdownOptions) (dto.SampleTemplateDropdownOptions, error) {
	totalOptions := 0
	normalize := func(field string, values []string) ([]string, error) {
		unique := make([]string, 0, len(values))
		seen := make(map[string]struct{}, len(values))
		for _, raw := range values {
			value := strings.TrimSpace(raw)
			if value == "" {
				continue
			}
			if len([]rune(value)) > 512 {
				return nil, fmt.Errorf("%s dropdown option exceeds 512 characters", field)
			}
			if _, exists := seen[value]; exists {
				continue
			}
			seen[value] = struct{}{}
			unique = append(unique, value)
			totalOptions++
			if totalOptions > 20000 {
				return nil, errors.New("too many sample template dropdown options")
			}
		}
		return unique, nil
	}

	var err error
	if options.SampleModels, err = normalize("sample_models", options.SampleModels); err != nil {
		return dto.SampleTemplateDropdownOptions{}, err
	}
	if options.SpecimenGroups, err = normalize("specimen_groups", options.SpecimenGroups); err != nil {
		return dto.SampleTemplateDropdownOptions{}, err
	}
	if options.Preservatives, err = normalize("preservatives", options.Preservatives); err != nil {
		return dto.SampleTemplateDropdownOptions{}, err
	}
	if options.Packagings, err = normalize("packagings", options.Packagings); err != nil {
		return dto.SampleTemplateDropdownOptions{}, err
	}
	if options.Sexes, err = normalize("sexes", options.Sexes); err != nil {
		return dto.SampleTemplateDropdownOptions{}, err
	}
	if options.UnitAges, err = normalize("unit_ages", options.UnitAges); err != nil {
		return dto.SampleTemplateDropdownOptions{}, err
	}
	if options.Vaccinated, err = normalize("vaccinated", options.Vaccinated); err != nil {
		return dto.SampleTemplateDropdownOptions{}, err
	}
	if options.LocationTypes, err = normalize("location_types", options.LocationTypes); err != nil {
		return dto.SampleTemplateDropdownOptions{}, err
	}
	if options.SampleLocations, err = normalize("sample_locations", options.SampleLocations); err != nil {
		return dto.SampleTemplateDropdownOptions{}, err
	}
	options.SpecimensByGroup, err = normalizeGroupedTemplateOptions("specimens_by_group", options.SpecimensByGroup, normalize)
	if err != nil {
		return dto.SampleTemplateDropdownOptions{}, err
	}
	options.SpeciesByGroup, err = normalizeGroupedTemplateOptions("species_by_group", options.SpeciesByGroup, normalize)
	if err != nil {
		return dto.SampleTemplateDropdownOptions{}, err
	}
	return options, nil
}

func normalizeGroupedTemplateOptions(
	field string,
	values map[string][]string,
	normalize func(string, []string) ([]string, error),
) (map[string][]string, error) {
	normalized := make(map[string][]string, len(values))
	for group, options := range values {
		group = strings.TrimSpace(group)
		if group == "" {
			return nil, fmt.Errorf("%s group name cannot be empty", field)
		}
		groupOptions, err := normalize(field+"."+group, options)
		if err != nil {
			return nil, err
		}
		normalized[group] = groupOptions
	}
	return normalized, nil
}

func hasSampleTemplateDropdownOptions(options dto.SampleTemplateDropdownOptions) bool {
	return len(options.SampleModels)+len(options.SpecimenGroups)+len(options.Preservatives)+
		len(options.Packagings)+len(options.Sexes)+len(options.UnitAges)+len(options.Vaccinated)+
		len(options.LocationTypes)+len(options.SpecimensByGroup)+len(options.SpeciesByGroup) > 0
}

func writeSampleTemplateOptionColumn(
	f *excelize.File,
	columnName, header, definedName string,
	values []string,
) error {
	if err := f.SetCellValue(sampleDropdownCatalogSheet, columnName+"1", header); err != nil {
		return err
	}
	if len(values) == 0 {
		return nil
	}
	for index, value := range values {
		cell := fmt.Sprintf("%s%d", columnName, index+2)
		if err := f.SetCellValue(sampleDropdownCatalogSheet, cell, value); err != nil {
			return err
		}
	}
	endRow := len(values) + 1
	refersTo := fmt.Sprintf("'%s'!$%s$2:$%s$%d", sampleDropdownCatalogSheet, columnName, columnName, endRow)
	return setSampleTemplateDefinedName(f, definedName, refersTo)
}

func setSampleTemplateDefinedName(f *excelize.File, name, refersTo string) error {
	for _, definedName := range f.GetDefinedName() {
		if definedName.Name != name {
			continue
		}
		scope := definedName.Scope
		if scope == "Workbook" {
			scope = ""
		}
		if err := f.DeleteDefinedName(&excelize.DefinedName{Name: name, Scope: scope}); err != nil {
			return err
		}
	}
	return f.SetDefinedName(&excelize.DefinedName{Name: name, RefersTo: refersTo})
}

func addSampleTemplateDropdownValidation(
	f *excelize.File,
	sheetName string,
	headerRowIdx int,
	headerMap map[string]int,
	aliases []string,
	formula, title string,
) error {
	columnIndex, ok := findHeaderIndex(headerMap, aliases)
	if !ok {
		return nil
	}
	columnName, err := excelize.ColumnNumberToName(columnIndex + 1)
	if err != nil {
		return err
	}
	startRow := headerRowIdx + 2
	if err := removeOverlappingColumnValidations(f, sheetName, columnName, startRow, 5000); err != nil {
		return err
	}
	validation := excelize.NewDataValidation(true)
	validation.Sqref = fmt.Sprintf("%s%d:%s5000", columnName, startRow, columnName)
	if strings.HasPrefix(formula, "=") {
		if err := validation.SetDropList([]string{formula}); err != nil {
			return err
		}
	} else {
		validation.SetSqrefDropList(formula)
	}
	validation.SetInput(title, "Pilih nilai dari daftar yang tersedia.")
	validation.SetError(excelize.DataValidationErrorStyleStop, "Pilihan tidak valid", "Pilih nilai dari daftar yang tersedia.")
	validation.ShowInputMessage = true
	validation.ShowErrorMessage = true
	return f.AddDataValidation(sheetName, validation)
}

func (s *SubmissionService) GetUploadedSampleTemplate() (*models.SubmissionSampleTemplate, error) {
	return repositories.GetLatestSubmissionSampleTemplate()
}

func (s *SubmissionService) SaveUploadedSampleTemplate(userID uint, filePath string, fileName string) error {
	return repositories.CreateSubmissionSampleTemplate(&models.SubmissionSampleTemplate{
		UploadedByUserID: userID,
		FilePath:         filePath,
		FileName:         fileName,
	})
}

func (s *SubmissionService) ImportSamplesFromTemplate(submissionID uint, file io.Reader) (dto.SampleTemplateImportResponse, error) {
	LogSystemActivity(fmt.Sprintf("Memulai impor sampel dari templat untuk submission ID %d", submissionID))
	samples, err := ParseSamplesFromTemplateExcel(file)
	if err != nil {
		return dto.SampleTemplateImportResponse{}, err
	}

	return dto.SampleTemplateImportResponse{
		SubmissionID: submissionID,
		Samples:      samples,
		TotalSamples: len(samples),
	}, nil
}

func CreateSubmission(sub *models.Submission) error {
	sub.ProcessStatus = "pending_verification"

	return repositories.CreateSubmission(sub)
}

func CreateSubmissionWithSamplesAndTests(userID uint, req dto.SubmissionRequest) (uint, error) {
	submission := buildSubmission(userID, req)

	err := repositories.InTransaction(func(tx *gorm.DB) error {
		if err := repositories.CreateSubmissionWithTicket(tx, &submission); err != nil {
			return err
		}

		if err := createSamplesAndTestsTx(tx, submission.ID, req.Samples); err != nil {
			return err
		}

		return repositories.DeleteSubmissionDraftTx(tx, userID)
	})
	if err != nil {
		return 0, err
	}

	NotifySubmissionStatusChanged(submission.ID, submission.ProcessStatus)
	LogSystemActivity(fmt.Sprintf("Submission baru dibuat oleh user ID %d dengan nomor tiket %s", userID, submission.NoTicket))
	return submission.ID, nil
}

func GetSubmissionsByUser(userID uint) ([]models.Submission, error) {
	return repositories.GetSubmissionsByUser(userID)
}

func GetAllSubmissions() ([]models.Submission, error) {
	return repositories.GetAllSubmissions()
}

func UpdateSubmission(id uint, data map[string]interface{}) error {
	return repositories.UpdateSubmission(id, data)
}

func ApproveSubmission(id uint) error {
	// Verify submission exists and is in correct status for approval
	submission, err := repositories.GetSubmissionByID(id)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return errors.New("submission not found")
		}
		return err
	}

	if submission.ProcessStatus != "pending_verification" {
		return errors.New("submission can only be approved when status is pending_verification")
	}

	err = UpdateSubmissionStatusWithNotification(id, "approved")
	if err == nil {
		LogSystemActivity(fmt.Sprintf("Submission ID %d disetujui oleh admin", id))
	}
	return err
}

func RejectSubmission(id uint) error {
	// Verify submission exists and is in correct status for rejection
	submission, err := repositories.GetSubmissionByID(id)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return errors.New("submission not found")
		}
		return err
	}

	if submission.ProcessStatus != "pending_verification" {
		return errors.New("submission can only be rejected when status is pending_verification")
	}

	err = UpdateSubmissionStatusWithNotification(id, "rejected")
	if err == nil {
		LogSystemActivity(fmt.Sprintf("Submission ID %d ditolak oleh admin", id))
	}
	return err
}

func UpdateSubmissionStatusWithNotification(submissionID uint, status string) error {
	if err := repositories.UpdateSubmissionStatus(submissionID, status); err != nil {
		return err
	}

	NotifySubmissionStatusChanged(submissionID, status)
	return nil
}

func UpdateSubmissionWithSamplesAndTests(
	submissionID uint,
	userID uint,
	req dto.UpdateSubmissionRequest,
) error {
	err := repositories.InTransaction(func(tx *gorm.DB) error {
		submission, err := repositories.GetSubmissionByIDTx(tx, submissionID)
		if err != nil {
			return err
		}

		if submission.UserID != userID {
			return errors.New("unauthorized")
		}

		if submission.ProcessStatus != "pending_verification" {
			return errors.New("submission cannot be edited after verification")
		}

		submission.TypeService = req.TypeService
		submission.PurposeOfTest = req.PurposeOfTest
		submission.SampleTaker = req.SampleTaker
		submission.Notes = req.Notes
		submission.SamplesCount = totalSampleQuantity(req.Samples)

		if err := repositories.SaveSubmissionTx(tx, &submission); err != nil {
			return err
		}

		if err := repositories.DeleteTestRequestsBySubmissionIDTx(tx, submissionID); err != nil {
			return err
		}

		if err := repositories.DeleteSamplesBySubmissionIDTx(tx, submissionID); err != nil {
			return err
		}

		if err := createSamplesAndTestsTx(tx, submission.ID, req.Samples); err != nil {
			return err
		}

		return nil
	})
	if err == nil {
		LogSystemActivity(fmt.Sprintf("Submission ID %d diperbarui oleh user ID %d", submissionID, userID))
	}
	return err
}

func buildSubmission(userID uint, req dto.SubmissionRequest) models.Submission {
	return models.Submission{
		UserID:            userID,
		TypeService:       req.TypeService,
		PurposeOfTest:     req.PurposeOfTest,
		DateOfSend:        parseDateOrNil(req.DateOfSend),
		DateOfReceive:     parseDateOrNil(req.DateOfReceive),
		SampleTaker:       req.SampleTaker,
		IDIsikhnas:        req.IDIsikhnas,
		DiagnosisRequired: req.DiagnosisRequired,
		AgendaNo:          req.AgendaNo,
		CustLetterNo:      req.CustLetterNo,
		CourierName:       req.CourierName,
		CourierContact:    req.CourierContact,
		SamplesCount:      totalSampleQuantity(req.Samples),
		Notes:             req.Notes,
		ProcessStatus:     "pending_verification",
		AttachmentDoc:     req.AttachmentDoc,
	}
}

// totalSampleQuantity menghitung jumlah sampel dari total_sample tiap baris.
// Nilai kosong/0 dianggap 1 agar konsisten dengan form customer.
func totalSampleQuantity(samples []dto.SampleInput) int {
	total := int64(0)
	for _, sample := range samples {
		total += normalizeTotalSample(sample.TotalSample)
	}
	return int(total)
}

func normalizeTotalSample(quantity int64) int64 {
	if quantity <= 0 {
		return 1
	}
	return quantity
}

func createSamplesAndTestsTx(tx *gorm.DB, submissionID uint, samples []dto.SampleInput) error {
	for _, sampleReq := range samples {
		productionDate, err := parseDate(sampleReq.ProductionDate)
		if err != nil {
			return fmt.Errorf("invalid production_date for sample %s: %w", sampleReq.SampleCodeCust, err)
		}

		expiredDate, err := parseDate(sampleReq.ExpiredDate)
		if err != nil {
			return fmt.Errorf("invalid expired_date for sample %s: %w", sampleReq.SampleCodeCust, err)
		}

		sample := models.Sample{
			SubmissionID:   submissionID,
			SampleCodeCust: sampleReq.SampleCodeCust,
			SampleModel:    sampleReq.SampleModel,
			SpecimenGroup:  sampleReq.SpecimenGroup,
			SpecimenType:   sampleReq.SpecimenType,
			Species:        sampleReq.Species,
			Preservative:   sampleReq.Preservative,
			Packaging:      sampleReq.Packaging,
			ProductionDate: productionDate,
			ExpiredDate:    expiredDate,
			Sex:            sampleReq.Sex,
			Age:            sampleReq.Age,
			UnitAge:        sampleReq.UnitAge,
			Owner:          sampleReq.Owner,
			TestType:       sampleReq.TestType,
			LocationType:   sampleReq.LocationType,
			LocationSmpl:   sampleReq.LocationSmpl,
			Volume:         sampleReq.Volume,
			Condition:      sampleReq.Condition,
			IsVaccinated:   sampleReq.IsVaccinated,
			TotalSample:    normalizeTotalSample(sampleReq.TotalSample),
		}

		if err := repositories.CreateSampleTx(tx, &sample); err != nil {
			return err
		}

		for _, testReq := range sampleReq.Tests {
			service, err := repositories.GetTestServiceByIDTx(tx, testReq.TestServiceID)
			if err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return fmt.Errorf("test service with id %d not found", testReq.TestServiceID)
				}
				return err
			}

			createReq := models.TestRequest{
				SampleID:      sample.ID,
				TestServiceID: testReq.TestServiceID,
				PriceAtMoment: service.Price,
			}

			if err := repositories.CreateTestRequestTx(tx, &createReq); err != nil {
				return err
			}
		}
	}

	return nil
}

func GetSubmissionTracking(submissionID uint, userID uint) (dto.SubmissionTrackingResponse, error) {

	submission, err := repositories.GetSubmissionTracking(submissionID)
	if err != nil {
		return dto.SubmissionTrackingResponse{}, err
	}

	// ownership validation
	if submission.UserID != userID {
		return dto.SubmissionTrackingResponse{}, errors.New("unauthorized")
	}

	resp := dto.SubmissionTrackingResponse{
		SubmissionID:  submission.ID,
		ProcessStatus: submission.ProcessStatus,
		LHUAvailable:  submission.LHU != nil,
	}

	if submission.Billing != nil {
		resp.BillingStatus = submission.Billing.PaymentStatus
	}

	return resp, nil
}

func GetSubmissionTrackingTimeline(
	submissionID uint,
	userID uint,
) (dto.SubmissionTrackingTimelineResponse, error) {

	submission, err := repositories.GetSubmissionTracking(submissionID)
	if err != nil {
		return dto.SubmissionTrackingTimelineResponse{}, err
	}

	if submission.UserID != userID {
		return dto.SubmissionTrackingTimelineResponse{}, errors.New("unauthorized")
	}

	steps := []dto.TrackingStep{
		{Step: 1, Label: "Pengajuan dibuat", Status: "completed"},
		{Step: 2, Label: "Diverifikasi admin", Status: "pending"},
		{Step: 3, Label: "Menunggu pembayaran", Status: "pending"},
		{Step: 4, Label: "Sedang diproses lab", Status: "pending"},
		{Step: 5, Label: "LHU tersedia", Status: "pending"},
	}

	currentStep := 1

	switch submission.ProcessStatus {
	case "pending_verification":
		currentStep = 1
		steps[0].Status = "current"

	case "awaiting_payment", "menunggu_pembayaran":
		currentStep = 3
		steps[1].Status = "completed"
		steps[2].Status = "current"

	case "awaiting_verification", "menunggu_verifikasi_pembayaran":
		currentStep = 3
		steps[1].Status = "completed"
		steps[2].Status = "current"

	case "processed", "diproses":
		currentStep = 4
		steps[1].Status = "completed"
		steps[2].Status = "completed"
		steps[3].Status = "current"

	case "done", "selesai":
		currentStep = 5
		for i := range steps[:4] {
			steps[i].Status = "completed"
		}
		steps[4].Status = "current"
	}

	return dto.SubmissionTrackingTimelineResponse{
		SubmissionID:  submission.ID,
		CurrentStep:   currentStep,
		CurrentStatus: submission.ProcessStatus,
		Timeline:      steps,
	}, nil
}

// ExportSubmissionsExcel fills the supplied workbook template without
// rebuilding its styles, dimensions, validations, or hidden lookup sheets.
func ExportSubmissionsExcel(
	req dto.ExportSubmissionRequest,
	exportedBy string,
) (*bytes.Buffer, error) {
	submissions, err := repositories.GetSubmissionsForExport(req.SubmissionIDs, req.ExportAll)
	if err != nil {
		return nil, err
	}

	f, err := excelize.OpenReader(bytes.NewReader(exportTemplateBytes))
	if err != nil {
		return nil, fmt.Errorf("failed to open export template: %w", err)
	}
	defer f.Close()
	sheet := "samplesmaster"
	// The jenis_uji lookup sheet is no longer used. Remove it together with the
	// defined name that points to it so Excel opens the workbook cleanly.
	if index, err := f.GetSheetIndex("jenis_uji"); err == nil && index >= 0 {
		if err := f.DeleteSheet("jenis_uji"); err != nil {
			return nil, err
		}
	}
	_ = f.DeleteDefinedName(&excelize.DefinedName{Name: "test_list"})
	rows, err := f.GetRows(sheet)
	if err != nil {
		return nil, err
	}
	headerMap := resolveExportHeaderMap(rows)
	// Delete Jenis Uji from right to left so all original template formatting
	// remains attached to the corresponding columns.
	if column, ok := findHeaderIndex(headerMap, []string{"testserviceid"}); ok {
		columnName, _ := excelize.ColumnNumberToName(column + 1)
		if err := f.RemoveCol(sheet, columnName); err != nil {
			return nil, err
		}
		// RemoveCol shifts cells but leaves dropdown formulas pointing at the
		// old coordinates. Re-align them so dependent dropdowns keep working.
		if err := shiftSheetValidationColumns(f, sheet, column+1); err != nil {
			return nil, err
		}
	}
	rows, err = f.GetRows(sheet)
	if err != nil {
		return nil, err
	}
	headerMap = resolveExportHeaderMap(rows)
	templateLastRow := len(rows)
	tableColumns := 0
	for _, col := range headerMap {
		if col+1 > tableColumns {
			tableColumns = col + 1
		}
	}
	// Remember the per-column data styles (borders, number formats) from the
	// template's first data row so extra rows can reuse them.
	templateStyles := make([]int, tableColumns+1)
	if templateLastRow >= 2 {
		for col := 1; col <= tableColumns; col++ {
			cell, _ := excelize.CoordinatesToCellName(col, 2)
			styleID, styleErr := f.GetCellStyle(sheet, cell)
			if styleErr != nil {
				return nil, styleErr
			}
			templateStyles[col] = styleID
		}
	}
	// Capture the hidden helper formulas (for example the specimen kingdom and
	// ID lookup columns) from the template's first data row. They drive the
	// dependent Specimen and Hewan / Species dropdowns and must be replicated
	// for every exported row.
	helperFormulas := map[int]string{}
	if templateLastRow >= 2 {
		for col := 1; col <= 40; col++ {
			cell, _ := excelize.CoordinatesToCellName(col, 2)
			formula, formulaErr := f.GetCellFormula(sheet, cell)
			if formulaErr != nil {
				return nil, formulaErr
			}
			if strings.TrimSpace(formula) != "" {
				helperFormulas[col] = formula
			}
		}
	}
	// Remove sample/example rows while retaining row 1's original formatting.
	for row := 2; row <= len(rows); row++ {
		for col := 1; col <= 40; col++ {
			cell, _ := excelize.CoordinatesToCellName(col, row)
			if err := f.SetCellValue(sheet, cell, nil); err != nil {
				return nil, err
			}
		}
	}

	row := 2
	for _, submission := range submissions {
		for _, sample := range submission.Samples {
			values := map[string]interface{}{
				"samplecodecust": sample.SampleCodeCust, "kodepool": "",
				"specimengroup": sample.SpecimenGroup, "specimentype": sample.SpecimenType,
				"species": sample.Species, "batch": "", "preservative": sample.Preservative,
				"packaging": sample.Packaging, "productiondate": "", "expireddate": "",
				"sex": sample.Sex, "age": strconv.FormatFloat(sample.Age, 'f', -1, 64), "unitage": sample.UnitAge,
				"owner": sample.Owner, "locationsmpl": sample.LocationSmpl,
				"isvaccinated": sample.IsVaccinated,
			}
			for key, value := range values {
				if col, ok := findHeaderIndex(headerMap, []string{key}); ok {
					cell, _ := excelize.CoordinatesToCellName(col+1, row)
					if err := f.SetCellValue(sheet, cell, value); err != nil {
						return nil, err
					}
				}
			}
			row++
		}
	}

	lastDataRow := row - 1
	// Restore helper formulas for every exported row so each row's dependent
	// dropdowns reference its own Specimen Group / species lookup values.
	for dataRow := 2; dataRow <= lastDataRow; dataRow++ {
		for col, formula := range helperFormulas {
			cell, _ := excelize.CoordinatesToCellName(col, dataRow)
			if err := f.SetCellValue(sheet, cell, nil); err != nil {
				return nil, err
			}
			adjusted := shiftFormulaRow(formula, 2, dataRow)
			if err := f.SetCellFormula(sheet, cell, adjusted); err != nil {
				return nil, err
			}
		}
	}
	// Extend the template validation ranges when the export contains more rows
	// than the template's example rows.
	if err := expandSheetValidationRows(f, sheet, lastDataRow); err != nil {
		return nil, err
	}
	// Copy template data styles to rows beyond the template so borders and
	// number formats always follow the exported data rows.
	if templateLastRow >= 2 && lastDataRow > templateLastRow {
		for col := 1; col <= tableColumns; col++ {
			styleID := templateStyles[col]
			if styleID == 0 {
				continue
			}
			startCell, _ := excelize.CoordinatesToCellName(col, templateLastRow+1)
			endCell, _ := excelize.CoordinatesToCellName(col, lastDataRow)
			if err := f.SetCellStyle(sheet, startCell, endCell, styleID); err != nil {
				return nil, err
			}
		}
	}
	// Remove borders/formatting from unused template rows so borders only
	// surround rows that actually contain written sample data.
	for r := lastDataRow + 1; r <= templateLastRow; r++ {
		if r < 2 {
			continue
		}
		for col := 1; col <= 40; col++ {
			cell, _ := excelize.CoordinatesToCellName(col, r)
			if err := f.SetCellStyle(sheet, cell, cell, 0); err != nil {
				return nil, err
			}
		}
	}

	calcMode := "auto"
	fullCalcOnLoad := true
	if err := f.SetCalcProps(&excelize.CalcPropsOptions{
		CalcMode:       &calcMode,
		FullCalcOnLoad: &fullCalcOnLoad,
	}); err != nil {
		return nil, err
	}

	buf := new(bytes.Buffer)
	if err := f.Write(buf); err != nil {
		return nil, err
	}
	return buf, nil
}

var cellRefPattern = regexp.MustCompile(`(\$?)([A-Z]{1,3})(\$?)(\d+)`)

// shiftSheetValidationColumns rewrites A1 references in dropdown formulas that
// point to the right of removedColumn, matching the shift done by RemoveCol.
func shiftSheetValidationColumns(f *excelize.File, sheet string, removedColumn int) error {
	validations, err := f.GetDataValidations(sheet)
	if err != nil {
		return err
	}
	for _, validation := range validations {
		formula1 := shiftFormulaColumns(validation.Formula1, removedColumn)
		formula2 := shiftFormulaColumns(validation.Formula2, removedColumn)
		if formula1 == validation.Formula1 && formula2 == validation.Formula2 {
			continue
		}
		// AddDataValidation writes the formula as raw inner XML, while
		// GetDataValidations returns an unescaped formula. Escape it again so
		// characters such as "<>" don't corrupt the worksheet XML.
		validation.Formula1 = escapeDataValidationFormula(formula1)
		validation.Formula2 = escapeDataValidationFormula(formula2)
		if err := f.DeleteDataValidation(sheet, validation.Sqref); err != nil {
			return err
		}
		if err := f.AddDataValidation(sheet, validation); err != nil {
			return err
		}
	}
	return nil
}

var dataValidationEscaper = strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;")

func escapeDataValidationFormula(formula string) string {
	return dataValidationEscaper.Replace(formula)
}

func shiftFormulaColumns(formula string, removedColumn int) string {
	if formula == "" || removedColumn <= 0 {
		return formula
	}
	return cellRefPattern.ReplaceAllStringFunc(formula, func(match string) string {
		parts := cellRefPattern.FindStringSubmatch(match)
		column, err := excelize.ColumnNameToNumber(parts[2])
		if err != nil || column <= removedColumn {
			return match
		}
		shifted, err := excelize.ColumnNumberToName(column - 1)
		if err != nil {
			return match
		}
		return parts[1] + shifted + parts[3] + parts[4]
	})
}

// shiftFormulaRow rewrites relative row references pointing at fromRow so a
// formula copied from the template's sample row applies to toRow instead.
func shiftFormulaRow(formula string, fromRow, toRow int) string {
	if formula == "" || fromRow <= 0 || toRow <= 0 || fromRow == toRow {
		return formula
	}
	return cellRefPattern.ReplaceAllStringFunc(formula, func(match string) string {
		parts := cellRefPattern.FindStringSubmatch(match)
		row, err := strconv.Atoi(parts[4])
		if err != nil || row != fromRow {
			return match
		}
		return parts[1] + parts[2] + parts[3] + strconv.Itoa(toRow)
	})
}

// expandSheetValidationRows extends list/date/number validation ranges down to
// lastDataRow, keeping the relative helper-row formula behaviour per row.
func expandSheetValidationRows(f *excelize.File, sheet string, lastDataRow int) error {
	if lastDataRow < 1 {
		return nil
	}
	validations, err := f.GetDataValidations(sheet)
	if err != nil {
		return err
	}
	for _, validation := range validations {
		expanded, changed := expandSqrefRows(validation.Sqref, lastDataRow)
		if !changed {
			continue
		}
		oldSqref := validation.Sqref
		validation.Sqref = expanded
		validation.Formula1 = escapeDataValidationFormula(validation.Formula1)
		validation.Formula2 = escapeDataValidationFormula(validation.Formula2)
		if err := f.DeleteDataValidation(sheet, oldSqref); err != nil {
			return err
		}
		if err := f.AddDataValidation(sheet, validation); err != nil {
			return err
		}
	}
	return nil
}

func expandSqrefRows(sqref string, lastDataRow int) (string, bool) {
	fields := strings.Fields(sqref)
	if len(fields) == 0 {
		return sqref, false
	}
	changed := false
	for i, field := range fields {
		parts := strings.SplitN(field, ":", 2)
		startCol, startRow, err := excelize.CellNameToCoordinates(parts[0])
		if err != nil {
			continue
		}
		endCol, endRow := startCol, startRow
		if len(parts) == 2 {
			endCol, endRow, err = excelize.CellNameToCoordinates(parts[1])
			if err != nil {
				continue
			}
		}
		if lastDataRow <= endRow {
			continue
		}
		endRow = lastDataRow
		startName, err := excelize.CoordinatesToCellName(startCol, startRow)
		if err != nil {
			continue
		}
		endName, err := excelize.CoordinatesToCellName(endCol, endRow)
		if err != nil {
			continue
		}
		fields[i] = startName + ":" + endName
		changed = true
	}
	if !changed {
		return sqref, false
	}
	return strings.Join(fields, " "), true
}

func resolveExportHeaderMap(rows [][]string) map[string]int {
	result := map[string]int{}
	if len(rows) == 0 {
		return result
	}
	for index, value := range rows[0] {
		key := normalizeHeader(value)
		switch key {
		case "kodesampel":
			result["samplecodecust"] = index
		case "kodepool":
			result["kodepool"] = index
		case "specimengroup":
			result["specimengroup"] = index
		case "specimen":
			result["specimentype"] = index
		case "hewanspecies":
			result["species"] = index
		case "batch":
			result["batch"] = index
		case "pengawet":
			result["preservative"] = index
		case "kemasan":
			result["packaging"] = index
		case "tanggalproduksi":
			result["productiondate"] = index
		case "tanggalkadaluarsa", "tanggalkedaluwarsa":
			result["expireddate"] = index
		case "jeniskelamin":
			result["sex"] = index
		case "umur":
			result["age"] = index
		case "unitumur":
			result["unitage"] = index
		case "pemilikhewan":
			result["owner"] = index
		case "lokasisampel":
			result["locationsmpl"] = index
		case "telahdivaksin":
			result["isvaccinated"] = index
		case "jenisuji":
			result["testserviceid"] = index
		}
	}
	return result
}

// ExportSubmissionsExcelLegacy is retained for reference while old exported
// workbooks are still being inspected. New callers must use the template
// compatible ExportSubmissionsExcel above.
func ExportSubmissionsExcelLegacy(
	req dto.ExportSubmissionRequest,
	exportedBy string,
) (*bytes.Buffer, error) {

	submissions, err := repositories.GetSubmissionsForExport(
		req.SubmissionIDs,
		req.ExportAll,
	)
	if err != nil {
		return nil, err
	}

	f := excelize.NewFile()

	// Style untuk header tabel
	headerStyle, err := f.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Color: "FFFFFF"},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"#4F81BD"}, Pattern: 1},
		Alignment: &excelize.Alignment{Vertical: "center", Horizontal: "center"},
		Border: []excelize.Border{
			{Type: "left", Color: "000000", Style: 1},
			{Type: "top", Color: "000000", Style: 1},
			{Type: "bottom", Color: "000000", Style: 1},
			{Type: "right", Color: "000000", Style: 1},
		},
	})
	if err != nil {
		return nil, err
	}
	// =========================
	// SHEET 1: METADATA
	// =========================
	metaSheet := "Metadata"
	f.SetSheetName("Sheet1", metaSheet)

	totalSamples := 0
	totalTests := 0

	for _, s := range submissions {
		totalSamples += len(s.Samples)
		for _, sample := range s.Samples {
			totalTests += len(sample.TestRequests)
		}
	}

	exportMode := "SELECTED"
	if req.ExportAll {
		exportMode = "ALL"
	}

	metadata := [][]interface{}{
		{"Generated At", time.Now().Format("2006-01-02 15:04:05")},
		{"Generated By", exportedBy},
		{"Export Mode", exportMode},
		{"Total Submissions", len(submissions)},
		{"Total Samples", totalSamples},
		{"Total Tests", totalTests},
	}

	for i, row := range metadata {
		f.SetCellValue(metaSheet, fmt.Sprintf("A%d", i+1), row[0])
		f.SetCellValue(metaSheet, fmt.Sprintf("B%d", i+1), row[1])
	}

	// =========================
	// SHEET 2: SUMMARY
	// =========================
	f.NewSheet("Summary")
	summaryHeaders := []string{"Submission ID", "Customer", "Email", "Status", "Samples Count"}
	for i, h := range summaryHeaders {
		cell, _ := excelize.CoordinatesToCellName(i+1, 1)
		f.SetCellValue("Summary", cell, h)
	}
	f.SetCellStyle("Summary", "A1", "E1", headerStyle)
	f.SetColWidth("Summary", "B", "C", 30)
	f.SetColWidth("Summary", "D", "D", 20)
	row := 2
	for _, s := range submissions {
		f.SetCellValue("Summary", fmt.Sprintf("A%d", row), s.ID)
		f.SetCellValue("Summary", fmt.Sprintf("B%d", row), s.User.FullName)
		f.SetCellValue("Summary", fmt.Sprintf("C%d", row), s.User.Email)
		f.SetCellValue("Summary", fmt.Sprintf("D%d", row), s.ProcessStatus)
		f.SetCellValue("Summary", fmt.Sprintf("E%d", row), len(s.Samples))
		row++
	}

	// =========================
	// SHEET 3: SAMPLES
	// =========================

	f.NewSheet("Samples")
	sampleHeaders := []string{
		"ID Pengajuan", "Kode Sampel", "Model Sampel", "Specimen Group", "Specimen Type",
		"Species", "Pengawet", "Kemasan",
		"Jenis Kelamin", "Umur", "Unit Umur", "Pemilik Hewan", "Jenis Pengujian",
		"Jenis Lokasi", "Lokasi Sampel", "Telah Divaksin", "Volume", "Kondisi Sampel",
		"Jumlah Sampel",
	}
	for i, h := range sampleHeaders {
		cell, _ := excelize.CoordinatesToCellName(i+1, 1)
		f.SetCellValue("Samples", cell, h)
	}
	f.SetCellStyle("Samples", "A1", "S1", headerStyle)
	f.SetColWidth("Samples", "A", "S", 20)
	f.SetPanes("Samples", &excelize.Panes{
		Freeze:      true,
		Split:       false,
		XSplit:      0,
		YSplit:      1,
		TopLeftCell: "A2",
		ActivePane:  "bottomLeft",
	})
	row = 2
	for _, s := range submissions {
		for _, sample := range s.Samples {
			f.SetCellValue("Samples", fmt.Sprintf("A%d", row), s.ID)
			f.SetCellValue("Samples", fmt.Sprintf("B%d", row), sample.SampleCodeCust)
			f.SetCellValue("Samples", fmt.Sprintf("C%d", row), sample.SampleModel)
			f.SetCellValue("Samples", fmt.Sprintf("D%d", row), sample.SpecimenGroup)
			f.SetCellValue("Samples", fmt.Sprintf("E%d", row), sample.SpecimenType)
			f.SetCellValue("Samples", fmt.Sprintf("F%d", row), sample.Species)
			f.SetCellValue("Samples", fmt.Sprintf("G%d", row), sample.Preservative)
			f.SetCellValue("Samples", fmt.Sprintf("H%d", row), sample.Packaging)
			f.SetCellValue("Samples", fmt.Sprintf("I%d", row), sample.Sex)
			f.SetCellValue("Samples", fmt.Sprintf("J%d", row), sample.Age)
			f.SetCellValue("Samples", fmt.Sprintf("K%d", row), sample.UnitAge)
			f.SetCellValue("Samples", fmt.Sprintf("L%d", row), sample.Owner)
			f.SetCellValue("Samples", fmt.Sprintf("M%d", row), sample.TestType)
			f.SetCellValue("Samples", fmt.Sprintf("N%d", row), sample.LocationType)
			f.SetCellValue("Samples", fmt.Sprintf("O%d", row), sample.LocationSmpl)
			f.SetCellValue("Samples", fmt.Sprintf("P%d", row), sample.IsVaccinated)
			f.SetCellValue("Samples", fmt.Sprintf("Q%d", row), sample.Volume)
			f.SetCellValue("Samples", fmt.Sprintf("R%d", row), sample.Condition)
			f.SetCellValue("Samples", fmt.Sprintf("S%d", row), sample.TotalSample)
			row++
		}
	}

	// =========================
	// SHEET 4: TESTS
	// =========================
	f.NewSheet("Tests")
	testHeaders := []string{"Submission ID", "Sample Code", "Test Name", "Price"}
	for i, h := range testHeaders {
		cell, _ := excelize.CoordinatesToCellName(i+1, 1)
		f.SetCellValue("Tests", cell, h)
	}
	f.SetCellStyle("Tests", "A1", "D1", headerStyle)
	f.SetColWidth("Tests", "B", "C", 30)
	row = 2
	for _, s := range submissions {
		for _, sample := range s.Samples {
			for _, test := range sample.TestRequests {
				f.SetCellValue("Tests", fmt.Sprintf("A%d", row), s.ID)
				f.SetCellValue("Tests", fmt.Sprintf("B%d", row), sample.SampleCodeCust)
				f.SetCellValue("Tests", fmt.Sprintf("C%d", row), test.TestService.TestName)
				f.SetCellValue("Tests", fmt.Sprintf("D%d", row), test.PriceAtMoment)
				row++
			}
		}
	}

	// =========================
	// SHEET 5: BILLING
	// =========================
	f.NewSheet("Billing")
	billingHeaders := []string{"Submission ID", "Kode Billing", "Total Harga", "Status Pembayaran", "Tanggal Dibuat", "Tanggal Dibayar"}
	for i, h := range billingHeaders {
		cell, _ := excelize.CoordinatesToCellName(i+1, 1)
		f.SetCellValue("Billing", cell, h)
	}
	f.SetCellStyle("Billing", "A1", "F1", headerStyle)
	f.SetColWidth("Billing", "B", "F", 25)
	row = 2
	for _, s := range submissions {
		if s.Billing != nil {
			f.SetCellValue("Billing", fmt.Sprintf("A%d", row), s.ID)
			f.SetCellValue("Billing", fmt.Sprintf("B%d", row), s.Billing.EBillingCode)
			f.SetCellValue("Billing", fmt.Sprintf("C%d", row), s.Billing.TotalAmount)
			f.SetCellValue("Billing", fmt.Sprintf("D%d", row), s.Billing.PaymentStatus)
			if s.Billing.IssuedAt != nil {
				f.SetCellValue("Billing", fmt.Sprintf("E%d", row), s.Billing.IssuedAt.Format("2006-01-02 15:04:05"))
			}
			if s.Billing.PaidAt != nil {
				f.SetCellValue("Billing", fmt.Sprintf("F%d", row), s.Billing.PaidAt.Format("2006-01-02 15:04:05"))
			}
			row++
		}
	}

	buf := new(bytes.Buffer)
	if err := f.Write(buf); err != nil {
		return nil, err
	}

	return buf, nil
}

func GenerateSampleTemplateExcel() (*bytes.Buffer, error) {
	return GenerateSampleTemplateExcelWithTestServices(nil)
}

func GenerateSampleTemplateExcelWithTestServices(testServices []models.TestService) (*bytes.Buffer, error) {
	return GenerateSampleTemplateExcelWithDropdownOptions(testServices, dto.SampleTemplateDropdownOptions{})
}

func GenerateSampleTemplateExcelWithDropdownOptions(
	testServices []models.TestService,
	options dto.SampleTemplateDropdownOptions,
) (*bytes.Buffer, error) {
	f := excelize.NewFile()
	defer f.Close()
	sheet := "SampleTemplate"
	if err := f.SetSheetName("Sheet1", sheet); err != nil {
		return nil, err
	}

	headers := []string{
		"Kode Sampel",
		"Model Sampel",
		"Specimen Group",
		"Specimen",
		"Hewan / Species",
		"Pengawet",
		"Kemasan",
		"Jenis Kelamin",
		"Umur",
		"Unit Umur",
		"Pemilik Hewan",
		"Jenis Uji",
		"Lokasi Sampel",
		"Telah Divaksin",
		"Total Sampel",
	}
	headers = append(headers, sampleRegionHeaders[:]...)

	for idx, h := range headers {
		col, _ := excelize.ColumnNumberToName(idx + 1)
		if err := f.SetCellValue(sheet, col+"1", h); err != nil {
			return nil, err
		}
	}

	example := []interface{}{
		"SAMPLE-001",
		"Serum",
		"Darah",
		"Serum",
		"Ayam",
		"None",
		"Tabung",
		"Jantan",
		1,
		"hari",
		"PT Maju Ternak",
		"",
		"",
		"Ya",
		1,
	}
	if len(options.SampleModels) > 0 {
		example[1] = options.SampleModels[0]
	}
	if len(options.SpecimenGroups) > 0 {
		group := options.SpecimenGroups[0]
		example[2] = group
		if specimens := options.SpecimensByGroup[group]; len(specimens) > 0 {
			example[3] = specimens[0]
		}
		if species := options.SpeciesByGroup[group]; len(species) > 0 {
			example[4] = species[0]
		}
	}
	if len(options.Preservatives) > 0 {
		example[5] = options.Preservatives[0]
	}
	if len(options.Packagings) > 0 {
		example[6] = options.Packagings[0]
	}
	if len(options.Sexes) > 0 {
		example[7] = options.Sexes[0]
	}
	if len(options.UnitAges) > 0 {
		example[9] = options.UnitAges[0]
	}
	if len(options.Vaccinated) > 0 {
		example[13] = options.Vaccinated[0]
	}
	if len(testServices) > 0 {
		if err := addSelectedTestServiceDropdown(f, sheet, "L", 0, testServices); err != nil {
			return nil, err
		}
		example[11] = fmt.Sprintf("%d - %s", testServices[0].ID, testServices[0].TestName)
	}
	for idx, value := range example {
		col, _ := excelize.ColumnNumberToName(idx + 1)
		if err := f.SetCellValue(sheet, col+"2", value); err != nil {
			return nil, err
		}
	}
	if err := formatSampleTemplateWorksheet(f, sheet, 0, headers, true); err != nil {
		return nil, err
	}

	buf := new(bytes.Buffer)
	if err := f.Write(buf); err != nil {
		return nil, err
	}

	withDropdowns, err := InjectSampleTemplateSystemDropdowns(buf.Bytes(), options)
	if err != nil {
		return nil, err
	}
	workbook, err := excelize.OpenReader(bytes.NewReader(withDropdowns.Bytes()))
	if err != nil {
		return nil, err
	}
	defer workbook.Close()
	if err := addSampleRegionFields(workbook, sheet, headers, 13); err != nil {
		return nil, err
	}
	return workbook.WriteToBuffer()
}

func ParseSamplesFromTemplateExcel(file io.Reader) ([]dto.SampleInput, error) {
	f, err := excelize.OpenReader(file)
	if err != nil {
		return nil, errors.New("failed to read excel file")
	}
	defer f.Close()

	sheetName := f.GetSheetName(0)
	if sheetName == "" {
		return nil, errors.New("excel sheet is empty")
	}

	rows, err := f.GetRows(sheetName)
	if err != nil {
		return nil, err
	}

	if len(rows) < 2 {
		return nil, errors.New("template must contain header and at least one data row")
	}

	headerMap, headerRowIdx, err := resolveSampleTemplateHeaderMap(rows)
	if err != nil {
		return nil, err
	}

	samples := make([]dto.SampleInput, 0)
	for rowIdx := headerRowIdx + 1; rowIdx < len(rows); rowIdx++ {
		row := rows[rowIdx]

		if isRowEmpty(row) {
			continue
		}

		sample := dto.SampleInput{
			SampleCodeCust: getCellValueByHeader(row, headerMap, []string{"samplecodecust", "samplecodecustomer", "samplecode", "sample code customer", "sample code cust", "kodesampel", "kodesampelcustomer"}),
			SampleModel:    getCellValueByHeader(row, headerMap, []string{"samplemodel", "sample model", "model sampel"}),
			SpecimenGroup:  getCellValueByHeader(row, headerMap, []string{"specimengroup", "specimen group", "kelompokspesimen"}),
			SpecimenType:   getCellValueByHeader(row, headerMap, []string{"specimentype", "specimen", "jenisspesimen"}),
			Species:        getCellValueByHeader(row, headerMap, []string{"species", "hewanspecies", "hewan species", "spesies"}),
			Preservative:   getCellValueByHeader(row, headerMap, []string{"preservative", "pengawet"}),
			Packaging:      getCellValueByHeader(row, headerMap, []string{"packaging", "kemasan"}),
			ProductionDate: getCellValueByHeader(row, headerMap, []string{"productiondate", "tanggalproduksi"}),
			ExpiredDate:    getCellValueByHeader(row, headerMap, []string{"expireddate", "tanggalkedaluwarsa", "tanggalkadaluarsa"}),
			Sex:            getCellValueByHeader(row, headerMap, []string{"sex", "jeniskelamin"}),
			UnitAge:        getCellValueByHeader(row, headerMap, []string{"unitage", "satuanumur"}),
			Owner:          getCellValueByHeader(row, headerMap, []string{"owner", "pemilik", "pemilikihewan"}),
			TestType:       getCellValueByHeader(row, headerMap, []string{"testtype", "test type", "jenis uji", "jenisuji", "tipepengujian"}),
			LocationType:   getCellValueByHeader(row, headerMap, []string{"locationtype", "location type", "jenis lokasi"}),
			IsVaccinated:   getCellValueByHeader(row, headerMap, []string{"isvaccinated", "is vaccinated", "telah divaksin", "vaksinasi"}),
			Volume:         getCellValueByHeader(row, headerMap, []string{"volume"}),
			Condition:      getCellValueByHeader(row, headerMap, []string{"condition", "kondisi"}),
			TotalSample:    1, // default to 1 if not provided
		}

		if sample.SampleCodeCust == "" && sample.SampleModel == "" {
			continue
		}

		if sample.SampleCodeCust == "" {
			return nil, fmt.Errorf("row %d: sample_code_cust is required", rowIdx+1)
		}
		if sample.SampleModel == "" {
			return nil, fmt.Errorf("row %d: sample_model is required", rowIdx+1)
		}
		sample.LocationSmpl, err = sampleLocationFromRow(f, sheetName, rowIdx+1, row, headerMap)
		if err != nil {
			return nil, fmt.Errorf("row %d: %w", rowIdx+1, err)
		}

		if sample.ProductionDate != "" {
			if _, err := parseDate(sample.ProductionDate); err != nil {
				return nil, fmt.Errorf("row %d: invalid production_date format, expected YYYY-MM-DD", rowIdx+1)
			}
		}
		if sample.ExpiredDate != "" {
			if _, err := parseDate(sample.ExpiredDate); err != nil {
				return nil, fmt.Errorf("row %d: invalid expired_date format, expected YYYY-MM-DD", rowIdx+1)
			}
		}

		ageStr := getCellValueByHeader(row, headerMap, []string{"age", "umur"})
		if ageStr != "" {
			age, err := strconv.ParseFloat(strings.TrimSpace(ageStr), 64)
			if err != nil {
				return nil, fmt.Errorf("row %d: age must be a number", rowIdx+1)
			}
			sample.Age = age
		}

		totalSampleStr := getCellValueByHeader(row, headerMap, []string{"totalsample", "total sample", "jumlahsampel"})
		if totalSampleStr == "" {
			sample.TotalSample = 1
		} else {
			totalSample, err := strconv.ParseInt(strings.TrimSpace(totalSampleStr), 10, 64)
			if err != nil || totalSample <= 0 {
				return nil, fmt.Errorf("row %d: total_sample must be a positive integer", rowIdx+1)
			}
			sample.TotalSample = totalSample
		}

		testsRaw := getCellValueByHeader(row, headerMap, []string{"testserviceid", "test service id", "testserviceids", "test service ids", "jenis uji", "testtype", "test type", "testids", "idpengujian"})
		if strings.TrimSpace(testsRaw) != "" {
			if looksLikeTestServiceSelection(testsRaw) {
				tests, err := parseOptionalTestServiceIDs(testsRaw)
				if err != nil {
					return nil, fmt.Errorf("row %d: %w", rowIdx+1, err)
				}
				sample.Tests = tests
				if len(tests) > 0 {
					sample.TestServiceID = tests[0].TestServiceID
				}
			} else if sample.TestType == "" {
				sample.TestType = testsRaw
			}
		}

		samples = append(samples, sample)
	}

	if len(samples) == 0 {
		return nil, errors.New("no valid sample data found")
	}

	return samples, nil
}

type headerSpec struct {
	canonical string
	aliases   []string
}

func resolveSampleTemplateHeaderMap(rows [][]string) (map[string]int, int, error) {
	headerSpecs := []headerSpec{
		{canonical: "samplecodecust", aliases: []string{"samplecodecust", "samplecodecustomer", "samplecode", "sample code cust", "sample code customer", "kode sampel", "kodesampel", "kodesampelcustomer"}},
		{canonical: "samplemodel", aliases: []string{"samplemodel", "sample model", "model sampel"}},
		{canonical: "specimengroup", aliases: []string{"specimengroup", "specimen group", "kelompokspesimen"}},
		{canonical: "specimentype", aliases: []string{"specimentype", "specimen", "jenisspesimen"}},
		{canonical: "species", aliases: []string{"species", "hewanspecies", "hewan species", "spesies"}},
		{canonical: "preservative", aliases: []string{"preservative", "pengawet"}},
		{canonical: "packaging", aliases: []string{"packaging", "kemasan"}},
		{canonical: "productiondate", aliases: []string{"productiondate", "production date", "tanggalproduksi"}},
		{canonical: "expireddate", aliases: []string{"expireddate", "expired date", "tanggalkedaluwarsa", "tanggalkadaluarsa"}},
		{canonical: "sex", aliases: []string{"sex", "jeniskelamin"}},
		{canonical: "age", aliases: []string{"age", "umur"}},
		{canonical: "unitage", aliases: []string{"unitage", "unit age", "satuanumur"}},
		{canonical: "owner", aliases: []string{"owner", "pemilik", "pemilikihewan"}},
		{canonical: "testserviceid", aliases: []string{"testserviceid", "test service id", "testserviceids", "test service ids", "jenis uji", "jenisuji", "testtype", "test type", "tipepengujian", "idpengujian"}},
		{canonical: "locationtype", aliases: []string{"locationtype", "location type", "jenis lokasi"}},
		{canonical: "locationsmpl", aliases: []string{"locationsmpl", "lokasi sampel"}},
		{canonical: "isvaccinated", aliases: []string{"isvaccinated", "is vaccinated", "telah divaksin", "vaksinasi"}},
		{canonical: "volume", aliases: []string{"volume"}},
		{canonical: "condition", aliases: []string{"condition", "kondisi"}},
		{canonical: "totalsample", aliases: []string{"totalsample", "total sampel", "jumlahsampel"}},
	}

	bestHeaderMap := map[string]int{}
	bestHeaderRowIdx := -1
	bestMatchCount := 0

	maxHeaderScanRows := len(rows)
	if maxHeaderScanRows > 10 {
		maxHeaderScanRows = 10
	}

	for rowIdx := 0; rowIdx < maxHeaderScanRows; rowIdx++ {
		row := rows[rowIdx]
		headerMap := map[string]int{}
		for idx, cell := range row {
			normalized := normalizeHeader(cell)
			if normalized != "" {
				headerMap[normalized] = idx
			}
		}

		matchCount := 0
		missingCore := false
		for _, spec := range headerSpecs {
			if _, ok := findHeaderIndex(headerMap, spec.aliases); ok {
				matchCount++
				continue
			}

			if spec.canonical == "samplecodecust" || spec.canonical == "samplemodel" {
				missingCore = true
			}
		}

		if missingCore {
			continue
		}

		if matchCount > bestMatchCount {
			bestMatchCount = matchCount
			bestHeaderMap = headerMap
			bestHeaderRowIdx = rowIdx
		}

		if matchCount == len(headerSpecs) {
			return headerMap, rowIdx, nil
		}
	}

	if bestHeaderRowIdx == -1 {
		return nil, -1, fmt.Errorf("missing required column: %s", "samplecodecust")
	}

	for _, required := range []headerSpec{
		{canonical: "samplecodecust", aliases: []string{"samplecodecust", "samplecodecustomer", "samplecode", "sample code cust", "sample code customer", "kode sampel", "kodesampel", "kodesampelcustomer"}},
	} {
		if _, ok := findHeaderIndex(bestHeaderMap, required.aliases); !ok {
			return nil, -1, fmt.Errorf("missing required column: %s", required.canonical)
		}
	}

	return bestHeaderMap, bestHeaderRowIdx, nil
}

func findHeaderIndex(headerMap map[string]int, aliases []string) (int, bool) {
	for _, alias := range aliases {
		if idx, ok := headerMap[normalizeHeader(alias)]; ok {
			return idx, true
		}
	}

	return 0, false
}

func parseOptionalTestServiceIDs(raw string) ([]dto.TestInput, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, nil
	}

	return parseTestServiceIDs(raw)
}

func parseTestServiceIDs(raw string) ([]dto.TestInput, error) {
	if strings.TrimSpace(raw) == "" {
		return nil, errors.New("test_service_ids is required")
	}

	tokens := strings.Split(raw, ",")
	tests := make([]dto.TestInput, 0, len(tokens))

	for _, token := range tokens {
		trimmed := strings.TrimSpace(token)
		if trimmed == "" {
			continue
		}

		id, err := parseTemplateTestServiceID(trimmed)
		if err != nil || id == 0 {
			return nil, fmt.Errorf("invalid test_service_ids value: %s", trimmed)
		}

		tests = append(tests, dto.TestInput{TestServiceID: id})
	}

	if len(tests) == 0 {
		return nil, errors.New("test_service_ids must contain at least one valid ID")
	}

	return tests, nil
}

func parseTemplateTestServiceID(raw string) (uint, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return 0, errors.New("test_service_id is required")
	}

	if id, err := strconv.ParseUint(trimmed, 10, 64); err == nil {
		if id == 0 {
			return 0, errors.New("test_service_id must be greater than zero")
		}
		return uint(id), nil
	}

	var digits strings.Builder
	for _, r := range trimmed {
		if unicode.IsDigit(r) {
			digits.WriteRune(r)
			continue
		}
		if digits.Len() > 0 {
			break
		}
	}

	if digits.Len() == 0 {
		return 0, fmt.Errorf("invalid test_service_id value: %s", trimmed)
	}

	id, err := strconv.ParseUint(digits.String(), 10, 64)
	if err != nil || id == 0 {
		return 0, fmt.Errorf("invalid test_service_id value: %s", trimmed)
	}

	return uint(id), nil
}

func looksLikeTestServiceSelection(raw string) bool {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return false
	}

	for _, r := range trimmed {
		if unicode.IsDigit(r) {
			return true
		}
		if unicode.IsLetter(r) {
			return false
		}
	}

	return false
}

func normalizeHeader(header string) string {
	header = strings.ToLower(strings.TrimSpace(header))
	return strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return r
		}
		return -1
	}, header)
}

func getCellValueByHeader(row []string, headerMap map[string]int, keys []string) string {
	for _, key := range keys {
		if idx, ok := headerMap[normalizeHeader(key)]; ok {
			if idx >= 0 && idx < len(row) {
				return strings.TrimSpace(row[idx])
			}
		}
	}
	return ""
}

func isRowEmpty(row []string) bool {
	for _, cell := range row {
		if strings.TrimSpace(cell) != "" {
			return false
		}
	}
	return true
}

func parseDate(value string) (*time.Time, error) {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return nil, nil
	}

	if serial, err := strconv.ParseFloat(trimmed, 64); err == nil {
		parsed, err := excelize.ExcelDateToTime(serial, false)
		if err == nil {
			return &parsed, nil
		}
	}

	dateLayouts := []string{
		time.DateOnly,
		"02/01/2006",
		"02-01-2006",
		"02/01/06",
		"02-01-06",
		"2006/01/02",
		"2006-1-2",
		"2/1/2006",
		"2-1-2006",
	}

	var lastErr error
	for _, layout := range dateLayouts {
		t, err := time.Parse(layout, trimmed)
		if err == nil {
			return &t, nil
		}
		lastErr = err
	}

	if lastErr == nil {
		lastErr = fmt.Errorf("invalid date")
	}

	return nil, lastErr
}

func parseDateOrNil(value string) *time.Time {
	t, _ := parseDate(value)
	return t
}
