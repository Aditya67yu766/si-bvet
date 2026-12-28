package services_test

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"fmt"
	"io"
	"si-bvet/internal/db"
	"si-bvet/internal/dto"
	"si-bvet/internal/models"
	. "si-bvet/internal/services"
	"strings"
	"time"

	"github.com/glebarez/sqlite"
	"github.com/onsi/ginkgo/v2"
	"github.com/onsi/gomega"
	"github.com/xuri/excelize/v2"
	"gorm.io/gorm"
)

var _ = ginkgo.Describe("SubmissionService", func() {
	var gdb *gorm.DB
	var dbCounter int

	ginkgo.BeforeEach(func() {
		var err error
		dbCounter++
		dsn := fmt.Sprintf("file:submission_service_%d_%d?mode=memory&cache=shared", time.Now().UnixNano(), dbCounter)
		gdb, err = gorm.Open(sqlite.Open(dsn), &gorm.Config{})
		gomega.Expect(err).ToNot(gomega.HaveOccurred())

		// set global DB used by repositories
		db.DB = gdb

		// Auto migrate minimal models used
		err = db.DB.AutoMigrate(&models.User{}, &models.Customer{}, &models.Admin{}, &models.Notification{}, &models.Submission{}, &models.SubmissionDraft{}, &models.SubmissionSampleTemplate{}, &models.Sample{}, &models.TestService{}, &models.TestRequest{}, &models.Billing{}, &models.LhuDocument{}, &models.Feedback{}, &models.FeedbackAnswer{})
		gomega.Expect(err).ToNot(gomega.HaveOccurred())
	})

	ginkgo.Describe("CreateSubmissionWithSamplesAndTests", func() {
		ginkgo.It("creates submission, samples and test requests successfully", func() {
			gomega.Expect(db.DB.Create(&models.SubmissionDraft{
				UserID:  10,
				Payload: `{"step":2}`,
			}).Error).ToNot(gomega.HaveOccurred())

			// Arrange: insert a TestService used by test requests
			svc := models.TestService{ID: 1, TestName: "Test A", Price: 150000}
			gomega.Expect(db.DB.Create(&svc).Error).ToNot(gomega.HaveOccurred())

			req := dto.SubmissionRequest{
				TypeService:   "regular",
				PurposeOfTest: "diagnosis",
				SampleTaker:   "vet",
				Notes:         "notes",
				Samples: []dto.SampleInput{
					{
						SampleCodeCust: "S1",
						SampleModel:    "unggas",
						SpecimenType:   "swab",
						Species:        "dog",
						Age:            2,
						Volume:         "5ml",
						Condition:      "fresh",
						TotalSample:    1,
						Tests:          []dto.TestInput{{TestServiceID: 1}},
					},
				},
			}

			// Act
			id, err := CreateSubmissionWithSamplesAndTests(10, req)

			// Assert
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(id).ToNot(gomega.Equal(uint(0)))

			var subs []models.Submission
			gomega.Expect(db.DB.Find(&subs).Error).ToNot(gomega.HaveOccurred())
			gomega.Expect(len(subs)).To(gomega.BeNumerically(">=", 1))
			gomega.Expect(subs[0].NoTicket).ToNot(gomega.BeEmpty())
			gomega.Expect(subs[0].NoTicket).To(gomega.HavePrefix("TCK-"))

			var samples []models.Sample
			gomega.Expect(db.DB.Find(&samples).Error).ToNot(gomega.HaveOccurred())
			gomega.Expect(len(samples)).To(gomega.BeNumerically(">=", 1))
			gomega.Expect(samples[0].SpecimenType).To(gomega.Equal("swab"))

			var tests []models.TestRequest
			gomega.Expect(db.DB.Find(&tests).Error).ToNot(gomega.HaveOccurred())
			gomega.Expect(len(tests)).To(gomega.BeNumerically(">=", 1))
			gomega.Expect(tests[0].PriceAtMoment).To(gomega.Equal(svc.Price))

			var draftCount int64
			gomega.Expect(db.DB.Model(&models.SubmissionDraft{}).Where("user_id = ?", 10).Count(&draftCount).Error).ToNot(gomega.HaveOccurred())
			gomega.Expect(draftCount).To(gomega.Equal(int64(0)))
		})

		ginkgo.It("stores samples_count as the sum of total_sample quantities", func() {
			svc := models.TestService{ID: 21, TestName: "Qty Test", Price: 50000}
			gomega.Expect(db.DB.Create(&svc).Error).ToNot(gomega.HaveOccurred())

			req := dto.SubmissionRequest{
				TypeService:   "regular",
				PurposeOfTest: "diagnosis",
				Samples: []dto.SampleInput{
					{SampleCodeCust: "Q-1", SampleModel: "Model", TotalSample: 1, Tests: []dto.TestInput{{TestServiceID: 21}}},
					{SampleCodeCust: "Q-2", SampleModel: "Model", TotalSample: 2, Tests: []dto.TestInput{{TestServiceID: 21}}},
					{SampleCodeCust: "Q-3", SampleModel: "Model", TotalSample: 0, Tests: []dto.TestInput{{TestServiceID: 21}}},
				},
			}

			id, err := CreateSubmissionWithSamplesAndTests(31, req)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())

			var sub models.Submission
			gomega.Expect(db.DB.First(&sub, id).Error).ToNot(gomega.HaveOccurred())
			gomega.Expect(sub.SamplesCount).To(gomega.Equal(4))

			var samples []models.Sample
			gomega.Expect(db.DB.Where("submission_id = ?", id).Order("id").Find(&samples).Error).ToNot(gomega.HaveOccurred())
			gomega.Expect(samples).To(gomega.HaveLen(3))
			gomega.Expect(samples[0].TotalSample).To(gomega.Equal(int64(1)))
			gomega.Expect(samples[1].TotalSample).To(gomega.Equal(int64(2)))
			gomega.Expect(samples[2].TotalSample).To(gomega.Equal(int64(1)))
		})

		ginkgo.It("rolls back transaction when test service not found", func() {
			// Arrange: no test service with ID 999
			req := dto.SubmissionRequest{
				TypeService:   "regular",
				PurposeOfTest: "diagnosis",
				SampleTaker:   "vet",
				Notes:         "notes",
				Samples: []dto.SampleInput{
					{
						SampleCodeCust: "S2",
						SampleModel:    "swab",
						SpecimenType:   "blood",
						Species:        "cat",
						Age:            1,
						Volume:         "2ml",
						Condition:      "fresh",
						TotalSample:    1,
						Tests:          []dto.TestInput{{TestServiceID: 999}},
					},
				},
			}

			// Act
			id, err := CreateSubmissionWithSamplesAndTests(11, req)

			// Assert - expect error and no submission persisted
			gomega.Expect(err).To(gomega.HaveOccurred())
			gomega.Expect(id).To(gomega.Equal(uint(0)))

			var subs []models.Submission
			gomega.Expect(db.DB.Find(&subs).Error).ToNot(gomega.HaveOccurred())
			// no submission for user 11
			var count int64
			db.DB.Model(&models.Submission{}).Where("user_id = ?", 11).Count(&count)
			gomega.Expect(count).To(gomega.Equal(int64(0)))
		})
	})

	ginkgo.Describe("UpdateSubmissionWithSamplesAndTests", func() {
		ginkgo.It("updates submission and replaces old samples/tests", func() {
			// Arrange
			svcOld := models.TestService{ID: 11, TestName: "Old", Price: 10000}
			svcNew := models.TestService{ID: 12, TestName: "New", Price: 25000}
			gomega.Expect(db.DB.Create(&svcOld).Error).ToNot(gomega.HaveOccurred())
			gomega.Expect(db.DB.Create(&svcNew).Error).ToNot(gomega.HaveOccurred())

			sub := models.Submission{
				UserID:        21,
				NoTicket:      "TCK-update-1",
				TypeService:   "old-service",
				PurposeOfTest: "old-purpose",
				SampleTaker:   "old-taker",
				Notes:         "old-notes",
				SamplesCount:  1,
				ProcessStatus: "pending_verification",
			}
			gomega.Expect(db.DB.Create(&sub).Error).ToNot(gomega.HaveOccurred())

			oldSample := models.Sample{
				SubmissionID:   sub.ID,
				SampleCodeCust: "OLD-1",
				SampleModel:    "blood",
				SpecimenType:   "swab",
				Species:        "cat",
				TotalSample:    1,
			}
			gomega.Expect(db.DB.Create(&oldSample).Error).ToNot(gomega.HaveOccurred())

			oldTest := models.TestRequest{
				SampleID:      oldSample.ID,
				TestServiceID: svcOld.ID,
				PriceAtMoment: svcOld.Price,
			}
			gomega.Expect(db.DB.Create(&oldTest).Error).ToNot(gomega.HaveOccurred())

			updateReq := dto.UpdateSubmissionRequest{
				TypeService:   "new-service",
				PurposeOfTest: "new-purpose",
				SampleTaker:   "new-taker",
				Notes:         "new-notes",
				Samples: []dto.SampleInput{
					{
						SampleCodeCust: "NEW-1",
						SampleModel:    "mamalia",
						SpecimenType:   "nasal swab",
						Species:        "dog",
						TotalSample:    2,
						Tests:          []dto.TestInput{{TestServiceID: svcNew.ID}},
					},
				},
			}

			// Act
			err := UpdateSubmissionWithSamplesAndTests(sub.ID, 21, updateReq)

			// Assert
			gomega.Expect(err).ToNot(gomega.HaveOccurred())

			var updated models.Submission
			gomega.Expect(db.DB.First(&updated, sub.ID).Error).ToNot(gomega.HaveOccurred())
			gomega.Expect(updated.TypeService).To(gomega.Equal("new-service"))
			gomega.Expect(updated.PurposeOfTest).To(gomega.Equal("new-purpose"))
			gomega.Expect(updated.SampleTaker).To(gomega.Equal("new-taker"))
			gomega.Expect(updated.Notes).To(gomega.Equal("new-notes"))
			gomega.Expect(updated.SamplesCount).To(gomega.Equal(2))

			var samples []models.Sample
			gomega.Expect(db.DB.Where("submission_id = ?", sub.ID).Find(&samples).Error).ToNot(gomega.HaveOccurred())
			gomega.Expect(samples).To(gomega.HaveLen(1))
			gomega.Expect(samples[0].SampleCodeCust).To(gomega.Equal("NEW-1"))
			gomega.Expect(samples[0].SpecimenType).To(gomega.Equal("nasal swab"))

			var tests []models.TestRequest
			gomega.Expect(db.DB.Joins("JOIN Samples ON Samples.id = TestRequest.samples_id").Where("Samples.submission_id = ?", sub.ID).Find(&tests).Error).ToNot(gomega.HaveOccurred())
			gomega.Expect(tests).To(gomega.HaveLen(1))
			gomega.Expect(tests[0].TestServiceID).To(gomega.Equal(svcNew.ID))
			gomega.Expect(tests[0].PriceAtMoment).To(gomega.Equal(svcNew.Price))
		})

		ginkgo.It("rolls back update when new test service is invalid", func() {
			// Arrange
			svcOld := models.TestService{ID: 31, TestName: "Old", Price: 11000}
			gomega.Expect(db.DB.Create(&svcOld).Error).ToNot(gomega.HaveOccurred())

			sub := models.Submission{
				UserID:        22,
				NoTicket:      "TCK-update-rollback-1",
				TypeService:   "stable-service",
				PurposeOfTest: "stable-purpose",
				SampleTaker:   "stable-taker",
				Notes:         "stable-notes",
				SamplesCount:  1,
				ProcessStatus: "pending_verification",
			}
			gomega.Expect(db.DB.Create(&sub).Error).ToNot(gomega.HaveOccurred())

			sample := models.Sample{
				SubmissionID:   sub.ID,
				SampleCodeCust: "KEEP-1",
				SampleModel:    "mamalia",
				Species:        "goat",
				TotalSample:    1,
			}
			gomega.Expect(db.DB.Create(&sample).Error).ToNot(gomega.HaveOccurred())

			testReq := models.TestRequest{
				SampleID:      sample.ID,
				TestServiceID: svcOld.ID,
				PriceAtMoment: svcOld.Price,
			}
			gomega.Expect(db.DB.Create(&testReq).Error).ToNot(gomega.HaveOccurred())

			updateReq := dto.UpdateSubmissionRequest{
				TypeService:   "broken-service",
				PurposeOfTest: "broken-purpose",
				SampleTaker:   "broken-taker",
				Notes:         "broken-notes",
				Samples: []dto.SampleInput{
					{
						SampleCodeCust: "BROKEN-1",
						SampleModel:    "swab",
						SpecimenType:   "blood",
						Species:        "dog",
						TotalSample:    1,
						Tests:          []dto.TestInput{{TestServiceID: 999999}},
					},
				},
			}

			// Act
			err := UpdateSubmissionWithSamplesAndTests(sub.ID, 22, updateReq)

			// Assert
			gomega.Expect(err).To(gomega.HaveOccurred())

			var unchanged models.Submission
			gomega.Expect(db.DB.First(&unchanged, sub.ID).Error).ToNot(gomega.HaveOccurred())
			gomega.Expect(unchanged.TypeService).To(gomega.Equal("stable-service"))
			gomega.Expect(unchanged.PurposeOfTest).To(gomega.Equal("stable-purpose"))
			gomega.Expect(unchanged.SampleTaker).To(gomega.Equal("stable-taker"))
			gomega.Expect(unchanged.Notes).To(gomega.Equal("stable-notes"))

			var sampleCount int64
			db.DB.Model(&models.Sample{}).Where("submission_id = ?", sub.ID).Count(&sampleCount)
			gomega.Expect(sampleCount).To(gomega.Equal(int64(1)))

			var testCount int64
			db.DB.Model(&models.TestRequest{}).
				Joins("JOIN Samples ON Samples.id = TestRequest.samples_id").
				Where("Samples.submission_id = ?", sub.ID).
				Count(&testCount)
			gomega.Expect(testCount).To(gomega.Equal(int64(1)))
		})

		ginkgo.It("returns unauthorized if user does not own submission", func() {
			// Arrange: create submission owned by user 1
			sub := models.Submission{UserID: 1, ProcessStatus: "pending_verification", TypeService: "t", NoTicket: "TCK-test-1"}
			gomega.Expect(db.DB.Create(&sub).Error).ToNot(gomega.HaveOccurred())

			// Act
			err := UpdateSubmissionWithSamplesAndTests(sub.ID, 2, dto.UpdateSubmissionRequest{})

			// Assert
			gomega.Expect(err).To(gomega.HaveOccurred())
			gomega.Expect(err.Error()).To(gomega.ContainSubstring("unauthorized"))
		})

		ginkgo.It("returns error when submission status is not editable", func() {
			// Arrange: create submission owned by user 3 but already approved
			sub := models.Submission{UserID: 3, ProcessStatus: "approved", TypeService: "t", NoTicket: "TCK-test-2"}
			gomega.Expect(db.DB.Create(&sub).Error).ToNot(gomega.HaveOccurred())

			// Act
			err := UpdateSubmissionWithSamplesAndTests(sub.ID, 3, dto.UpdateSubmissionRequest{})

			// Assert
			gomega.Expect(err).To(gomega.HaveOccurred())
			gomega.Expect(err.Error()).To(gomega.ContainSubstring("submission cannot be edited"))
		})
	})

	ginkgo.Describe("GetSubmissionTracking", func() {
		ginkgo.It("returns process status and lhu availability for owned submission", func() {
			// Arrange
			sub := models.Submission{
				UserID:        77,
				NoTicket:      "TCK-track-1",
				TypeService:   "svc",
				PurposeOfTest: "purpose",
				ProcessStatus: "processed",
			}
			gomega.Expect(db.DB.Create(&sub).Error).ToNot(gomega.HaveOccurred())

			lhu := models.LhuDocument{SubmissionID: sub.ID, NoLhu: "LHU-001", FilePath: "uploads/lhu.pdf"}
			gomega.Expect(db.DB.Create(&lhu).Error).ToNot(gomega.HaveOccurred())

			// Act
			resp, err := GetSubmissionTracking(sub.ID, 77)

			// Assert
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(resp.SubmissionID).To(gomega.Equal(sub.ID))
			gomega.Expect(resp.ProcessStatus).To(gomega.Equal("processed"))
			gomega.Expect(resp.LHUAvailable).To(gomega.BeTrue())
		})

		ginkgo.It("returns unauthorized when submission is not owned", func() {
			// Arrange
			sub := models.Submission{
				UserID:        88,
				NoTicket:      "TCK-track-2",
				TypeService:   "svc",
				PurposeOfTest: "purpose",
				ProcessStatus: "pending_verification",
			}
			gomega.Expect(db.DB.Create(&sub).Error).ToNot(gomega.HaveOccurred())

			// Act
			_, err := GetSubmissionTracking(sub.ID, 99)

			// Assert
			gomega.Expect(err).To(gomega.HaveOccurred())
			gomega.Expect(err.Error()).To(gomega.ContainSubstring("unauthorized"))
		})
	})

	ginkgo.Describe("GetSubmissionTrackingTimeline", func() {
		ginkgo.It("maps key statuses into expected timeline states", func() {
			testCases := []struct {
				status      string
				expectStep  int
				expectLabel string
			}{
				{status: "pending_verification", expectStep: 1, expectLabel: "Pengajuan dibuat"},
				{status: "approved", expectStep: 3, expectLabel: "Sedang diproses lab"},
				{status: "processed", expectStep: 3, expectLabel: "Sedang diproses lab"},
				{status: "done", expectStep: 5, expectLabel: "Berikan Penilaian"},
			}

			for i, tc := range testCases {
				sub := models.Submission{
					UserID:        120,
					NoTicket:      "TCK-timeline-case-" + string(rune('A'+i)),
					TypeService:   "svc",
					PurposeOfTest: "purpose",
					ProcessStatus: tc.status,
				}
				gomega.Expect(db.DB.Create(&sub).Error).ToNot(gomega.HaveOccurred())

				resp, err := GetSubmissionTrackingTimeline(sub.ID, 120)
				gomega.Expect(err).ToNot(gomega.HaveOccurred())
				gomega.Expect(resp.CurrentStep).To(gomega.Equal(tc.expectStep))
				gomega.Expect(resp.Timeline[tc.expectStep-1].Label).To(gomega.Equal(tc.expectLabel))
				gomega.Expect(resp.Timeline[tc.expectStep-1].Status).To(gomega.Equal("current"))
			}
		})

		ginkgo.It("maps statuses to timeline steps correctly", func() {
			// Arrange: create submission for user 7 with different statuses and assert mapping
			sub := models.Submission{UserID: 7, ProcessStatus: "processed", NoTicket: "TCK-test-3"}
			gomega.Expect(db.DB.Create(&sub).Error).ToNot(gomega.HaveOccurred())

			// Act
			resp, err := GetSubmissionTrackingTimeline(sub.ID, 7)

			// Assert
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(resp.SubmissionID).To(gomega.Equal(sub.ID))
			gomega.Expect(resp.CurrentStep).To(gomega.Equal(3))
			gomega.Expect(resp.CurrentStatus).To(gomega.Equal(sub.ProcessStatus))
		})

		ginkgo.It("returns unauthorized when requesting other user's timeline", func() {
			// Arrange: create submission for user 8
			sub := models.Submission{UserID: 8, ProcessStatus: "pending_verification", NoTicket: "TCK-test-4"}
			gomega.Expect(db.DB.Create(&sub).Error).ToNot(gomega.HaveOccurred())

			// Act
			_, err := GetSubmissionTrackingTimeline(sub.ID, 9)

			// Assert
			gomega.Expect(err).To(gomega.HaveOccurred())
			gomega.Expect(err.Error()).To(gomega.ContainSubstring("unauthorized"))
		})

		ginkgo.It("marks the assessment step completed when feedback is linked to the submission", func() {
			sub := models.Submission{UserID: 121, ProcessStatus: "done", NoTicket: "TCK-test-5", TypeService: "Aktif", PurposeOfTest: "diagnosis"}
			gomega.Expect(db.DB.Create(&sub).Error).ToNot(gomega.HaveOccurred())

			submissionID := sub.ID
			feedback := models.Feedback{
				Fullname:     "Pelanggan",
				Email:        "pelanggan@example.com",
				TypeService:  "Aktif",
				SubmissionID: &submissionID,
			}
			gomega.Expect(db.DB.Create(&feedback).Error).ToNot(gomega.HaveOccurred())

			resp, err := GetSubmissionTrackingTimeline(sub.ID, 121)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(resp.CurrentStep).To(gomega.Equal(5))
			gomega.Expect(resp.Timeline).To(gomega.HaveLen(5))
			gomega.Expect(resp.Timeline[4].Label).To(gomega.Equal("Berikan Penilaian"))
			gomega.Expect(resp.Timeline[4].Status).To(gomega.Equal("completed"))
			for _, step := range resp.Timeline {
				gomega.Expect(step.Status).To(gomega.Equal("completed"))
			}
		})
	})

	ginkgo.Describe("SampleTemplateExcel", func() {
		ginkgo.It("generates sample template excel successfully", func() {
			buf, err := GenerateSampleTemplateExcel()
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(buf).ToNot(gomega.BeNil())
			gomega.Expect(buf.Len()).To(gomega.BeNumerically(">", 0))

			workbook, err := excelize.OpenReader(bytes.NewReader(buf.Bytes()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			rows, err := workbook.GetRows("SampleTemplate")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			for _, header := range rows[0] {
				gomega.Expect(header).ToNot(gomega.BeElementOf("Tanggal Produksi", "Tanggal Kadaluarsa", "No. Surat Pelanggan", "No. Agenda"))
			}
		})

		ginkgo.It("formats the template and creates a usable dropdown for selected test services", func() {
			services := []models.TestService{
				{ID: 9, TestName: "ELISA", UnitLab: "Virologi"},
				{ID: 5, TestName: "PCR", UnitLab: "Virologi"},
			}
			buf, err := GenerateSampleTemplateExcelWithTestServices(services)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())

			workbook, err := excelize.OpenReader(bytes.NewReader(buf.Bytes()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			rows, err := workbook.GetRows("SampleTemplate")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(rows[0]).To(gomega.HaveLen(19))
			gomega.Expect(rows[1]).To(gomega.HaveLen(19))
			gomega.Expect(rows[1][5]).To(gomega.Equal("None"))
			gomega.Expect(rows[1][6]).To(gomega.Equal("Tabung"))
			gomega.Expect(rows[1][11]).To(gomega.Equal("9 - ELISA"))
			gomega.Expect(rows[1][13]).To(gomega.Equal("Ya"))

			validations, err := workbook.GetDataValidations("SampleTemplate")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(validations).To(gomega.HaveLen(5))
			gomega.Expect(validations[0].Sqref).To(gomega.Equal("L2:L5000"))
			gomega.Expect(validations[0].Formula1).To(gomega.Equal("SIBVETSelectedTestServices"))

			foundNamedRange := false
			for _, definedName := range workbook.GetDefinedName() {
				if definedName.Name == "SIBVETSelectedTestServices" &&
					strings.Contains(definedName.RefersTo, "TestServiceCatalog") &&
					strings.Contains(definedName.RefersTo, "$C$2:$C$3") {
					foundNamedRange = true
				}
			}
			gomega.Expect(foundNamedRange).To(gomega.BeTrue())

			headerStyle, err := workbook.GetCellStyle("SampleTemplate", "A1")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(headerStyle).To(gomega.BeNumerically(">", 0))
			headerTheme, err := workbook.GetStyle(headerStyle)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(headerTheme.Font.Bold).To(gomega.BeTrue())
			gomega.Expect(headerTheme.Font.Color).To(gomega.Equal("000000"))
			gomega.Expect(headerTheme.Fill.Color).To(gomega.Equal([]string{"BEC7DC"}))
			gomega.Expect(headerTheme.Border).To(gomega.HaveLen(4))

			bodyStyleIdx, err := workbook.GetCellStyle("SampleTemplate", "A2")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			bodyTheme, err := workbook.GetStyle(bodyStyleIdx)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(bodyTheme.Border).To(gomega.HaveLen(4))
			gomega.Expect(bodyTheme.Font.Color).To(gomega.Equal("000000"))
			// Baris kosong di bawah baris contoh tetap bergaris seperti tabel.
			emptyRowStyleIdx, err := workbook.GetCellStyle("SampleTemplate", "A50")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			emptyRowTheme, err := workbook.GetStyle(emptyRowStyleIdx)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(emptyRowTheme.Border).To(gomega.HaveLen(4))

			testTypeWidth, err := workbook.GetColWidth("SampleTemplate", "L")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(testTypeWidth).To(gomega.Equal(float64(20)))
		})

		ginkgo.It("adds system dropdowns and keeps specimen options dependent on specimen group", func() {
			options := dto.SampleTemplateDropdownOptions{
				SampleModels:   []string{"Mamalia", "Unggas"},
				SpecimenGroups: []string{"Hewan/Manusia", "Produk asal hewan"},
				SpecimensByGroup: map[string][]string{
					"Hewan/Manusia":     {"Darah", "Serum"},
					"Produk asal hewan": {"Daging", "Susu"},
				},
				SpeciesByGroup: map[string][]string{
					"Hewan/Manusia":     {"Sapi", "Ayam"},
					"Produk asal hewan": {"Sapi"},
				},
				Preservatives: []string{"Beku", "Segar"},
				Packagings:    []string{"Tube", "Botol Steril"},
				Sexes:         []string{"jantan", "betina"},
				UnitAges:      []string{"hari", "minggu", "bulan", "tahun"},
				Vaccinated:    []string{"Ya", "Tidak"},
				LocationTypes: []string{"Peternakan", "Pasar"},
				SampleLocations: []string{
					"Lampung", "Lampung Selatan", "Jatiagung", "Jatimulyo",
				},
			}
			buf, err := GenerateSampleTemplateExcelWithDropdownOptions(nil, options)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())

			workbookWithLegacyDropdowns, err := excelize.OpenReader(bytes.NewReader(buf.Bytes()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			for _, column := range []string{"A", "I", "K", "M", "O"} {
				legacyValidation := excelize.NewDataValidation(true)
				legacyValidation.Sqref = column + "2:" + column + "5000"
				gomega.Expect(legacyValidation.SetDropList([]string{"invalid legacy option"})).To(gomega.Succeed())
				gomega.Expect(workbookWithLegacyDropdowns.AddDataValidation("SampleTemplate", legacyValidation)).To(gomega.Succeed())
			}
			workbookWithLegacyBytes := new(bytes.Buffer)
			gomega.Expect(workbookWithLegacyDropdowns.Write(workbookWithLegacyBytes)).To(gomega.Succeed())
			buf, err = InjectSampleTemplateSystemDropdowns(workbookWithLegacyBytes.Bytes(), options)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())

			workbook, err := excelize.OpenReader(bytes.NewReader(buf.Bytes()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			rows, err := workbook.GetRows("SampleTemplate")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(rows[0]).To(gomega.Equal([]string{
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
				"Provinsi Sampel",
				"Kabupaten/Kota Sampel",
				"Kecamatan Sampel",
				"Desa/Kelurahan Sampel",
			}))
			gomega.Expect(rows[1][2]).To(gomega.Equal("Hewan/Manusia"))
			gomega.Expect(rows[1][3]).To(gomega.Equal("Darah"))
			gomega.Expect(rows[1][4]).To(gomega.Equal("Sapi"))
			validations, err := workbook.GetDataValidations("SampleTemplate")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			validationByRange := make(map[string]string, len(validations))
			validationTypeByRange := make(map[string]string, len(validations))
			for _, validation := range validations {
				validationByRange[validation.Sqref] = validation.Formula1
				validationTypeByRange[validation.Sqref] = validation.Type
			}
			gomega.Expect(validationByRange["B2:B5000"]).To(gomega.Equal("SIBVETSampleModels"))
			gomega.Expect(validationByRange["D2:D5000"]).To(gomega.Equal(`=INDIRECT(CONCATENATE("SIBVETSpecimens",MATCH($C2,SIBVETSpecimenGroups,0)))`))
			gomega.Expect(validationByRange["E2:E5000"]).To(gomega.Equal(`=INDIRECT(CONCATENATE("SIBVETAnimals",MATCH($C2,SIBVETSpecimenGroups,0)))`))
			gomega.Expect(validationTypeByRange["D2:D5000"]).To(gomega.Equal("list"))
			gomega.Expect(validationTypeByRange["E2:E5000"]).To(gomega.Equal("list"))
			gomega.Expect(validationTypeByRange["B2:B5000"]).To(gomega.Equal("list"))
			gomega.Expect(validationTypeByRange["C2:C5000"]).To(gomega.Equal("list"))
			gomega.Expect(validationTypeByRange["F2:F5000"]).To(gomega.Equal("list"))
			gomega.Expect(validationTypeByRange["G2:G5000"]).To(gomega.Equal("list"))
			gomega.Expect(validationTypeByRange["H2:H5000"]).To(gomega.Equal("list"))
			gomega.Expect(validationTypeByRange["J2:J5000"]).To(gomega.Equal("list"))
			gomega.Expect(validationTypeByRange["N2:N5000"]).To(gomega.Equal("list"))
			gomega.Expect(validations).To(gomega.HaveLen(13))
			for _, rangeWithoutDropdown := range []string{"A2:A5000", "I2:I5000", "K2:K5000", "M2:M5000", "O2:O5000"} {
				gomega.Expect(validationTypeByRange).ToNot(gomega.HaveKey(rangeWithoutDropdown))
			}
			gomega.Expect(workbook.GetCellValue("SampleDropdownCatalog", "B2")).To(gomega.Equal("Hewan/Manusia"))
			gomega.Expect(workbook.GetCellValue("SampleDropdownCatalog", "F2")).To(gomega.Equal("hari"))
			gomega.Expect(workbook.GetCellValue("SampleDropdownCatalog", "F3")).To(gomega.Equal("minggu"))
			gomega.Expect(workbook.GetCellValue("SampleDropdownCatalog", "F4")).To(gomega.Equal("bulan"))
			gomega.Expect(workbook.GetCellValue("SampleDropdownCatalog", "F5")).To(gomega.Equal("tahun"))
			gomega.Expect(workbook.GetCellValue("SampleDropdownCatalog", "I2")).To(gomega.Equal("Darah"))
			gomega.Expect(workbook.GetCellValue("SampleDropdownCatalog", "J2")).To(gomega.Equal("Sapi"))

			importedSamples, err := ParseSamplesFromTemplateExcel(bytes.NewReader(buf.Bytes()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(importedSamples).To(gomega.HaveLen(1))
			gomega.Expect(importedSamples[0].LocationSmpl).To(gomega.Equal("Lampung, Lampung Selatan, Jati Agung, Fajar Baru"))
			gomega.Expect(importedSamples[0].TotalSample).To(gomega.Equal(int64(1)))

			hasSampleModelName := false
			hasSpecimenName := false
			hasSpeciesName := false
			for _, definedName := range workbook.GetDefinedName() {
				if definedName.Name == "SIBVETSampleModels" &&
					strings.Contains(definedName.RefersTo, "SampleDropdownCatalog") {
					hasSampleModelName = true
				}
				if definedName.Name == "SIBVETSpecimens1" &&
					strings.Contains(definedName.RefersTo, "SampleDropdownCatalog") {
					hasSpecimenName = true
				}
				if definedName.Name == "SIBVETAnimals1" &&
					strings.Contains(definedName.RefersTo, "SampleDropdownCatalog") {
					hasSpeciesName = true
				}
			}
			gomega.Expect(hasSampleModelName).To(gomega.BeTrue())
			gomega.Expect(hasSpecimenName).To(gomega.BeTrue())
			gomega.Expect(hasSpeciesName).To(gomega.BeTrue())
		})

		ginkgo.It("keeps the sample location column free text without a dropdown", func() {
			options := dto.SampleTemplateDropdownOptions{
				SampleLocations: []string{"Lampung", "Lampung Selatan", "Jatiagung", "Jatimulyo"},
			}
			buf, err := GenerateSampleTemplateExcelWithDropdownOptions(nil, options)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())

			workbook, err := excelize.OpenReader(bytes.NewReader(buf.Bytes()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			validations, err := workbook.GetDataValidations("SampleTemplate")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(validations).To(gomega.HaveLen(4))

			// Pengguna mengetik lokasi sendiri, tanpa mengisi dropdown wilayah.
			for _, cell := range []string{"P2", "Q2", "R2", "S2"} {
				gomega.Expect(workbook.SetCellStr("SampleTemplate", cell, "")).To(gomega.Succeed())
			}
			gomega.Expect(workbook.SetCellValue("SampleTemplate", "M2", "Desa Suka Maju")).To(gomega.Succeed())
			typedTemplate := new(bytes.Buffer)
			gomega.Expect(workbook.Write(typedTemplate)).To(gomega.Succeed())

			reopened, err := excelize.OpenReader(bytes.NewReader(typedTemplate.Bytes()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			validations, err = reopened.GetDataValidations("SampleTemplate")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(validations).To(gomega.HaveLen(4))
			gomega.Expect(reopened.GetCellValue("SampleTemplate", "M2")).To(gomega.Equal("Desa Suka Maju"))

			importedSamples, err := ParseSamplesFromTemplateExcel(bytes.NewReader(typedTemplate.Bytes()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(importedSamples).To(gomega.HaveLen(1))
			gomega.Expect(importedSamples[0].LocationSmpl).To(gomega.Equal("Desa Suka Maju"))
		})

		ginkgo.It("removes unused columns from uploaded templates", func() {
			workbook := excelize.NewFile()
			sheet := workbook.GetSheetName(0)
			headers := []string{
				"Kode Sampel",
				"Model Sampel",
				"Tanggal Produksi",
				"Tanggal Kadaluarsa",
				"Volume",
				"Jenis Lokasi",
				"Jenis Uji",
			}
			for idx, header := range headers {
				column, err := excelize.ColumnNumberToName(idx + 1)
				gomega.Expect(err).ToNot(gomega.HaveOccurred())
				gomega.Expect(workbook.SetCellValue(sheet, column+"1", header)).To(gomega.Succeed())
			}
			gomega.Expect(workbook.SetCellValue(sheet, "A2", "S-001")).To(gomega.Succeed())
			gomega.Expect(workbook.SetCellValue(sheet, "B2", "Serum")).To(gomega.Succeed())
			gomega.Expect(workbook.SetCellValue(sheet, "C2", "2026-01-01")).To(gomega.Succeed())
			gomega.Expect(workbook.SetCellValue(sheet, "D2", "2026-02-01")).To(gomega.Succeed())
			gomega.Expect(workbook.SetCellValue(sheet, "E2", "5 ml")).To(gomega.Succeed())
			gomega.Expect(workbook.SetCellValue(sheet, "F2", "Peternakan")).To(gomega.Succeed())
			gomega.Expect(workbook.SetCellValue(sheet, "G2", "PCR")).To(gomega.Succeed())
			legacyValidation := excelize.NewDataValidation(true)
			legacyValidation.Sqref = "G2:G5000"
			gomega.Expect(legacyValidation.SetDropList([]string{"legacy test"})).To(gomega.Succeed())
			gomega.Expect(workbook.AddDataValidation(sheet, legacyValidation)).To(gomega.Succeed())

			uploadedTemplate := new(bytes.Buffer)
			gomega.Expect(workbook.Write(uploadedTemplate)).To(gomega.Succeed())
			selectedServices := []models.TestService{
				{ID: 9, TestName: "ELISA", UnitLab: "Virologi"},
				{ID: 5, TestName: "PCR", UnitLab: "Virologi"},
			}
			gomega.Expect(db.DB.Create(&selectedServices).Error).ToNot(gomega.HaveOccurred())

			cleanedTemplate, err := NewSubmissionService().ApplyTestServicesToUploadedTemplate(
				uploadedTemplate.Bytes(),
				[]uint{9, 5},
			)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())

			cleanedWorkbook, err := excelize.OpenReader(bytes.NewReader(cleanedTemplate.Bytes()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			rows, err := cleanedWorkbook.GetRows(sheet)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(rows[0]).To(gomega.Equal([]string{"Kode Sampel", "Model Sampel", "Jenis Uji"}))
			gomega.Expect(rows[1]).To(gomega.Equal([]string{"S-001", "Serum", "PCR"}))

			catalogRows, err := cleanedWorkbook.GetRows("TestServiceCatalog")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(catalogRows[1][2]).To(gomega.Equal("9 - ELISA"))
			gomega.Expect(catalogRows[2][2]).To(gomega.Equal("5 - PCR"))

			validations, err := cleanedWorkbook.GetDataValidations(sheet)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(validations).To(gomega.HaveLen(1))
			gomega.Expect(validations[0].Sqref).To(gomega.Equal("C2:C5000"))
			gomega.Expect(validations[0].Formula1).To(gomega.Equal("SIBVETSelectedTestServices"))
			testTypeWidth, err := cleanedWorkbook.GetColWidth(sheet, "C")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(testTypeWidth).To(gomega.Equal(float64(20)))
		})

		ginkgo.It("parses valid sample template rows", func() {
			f := excelize.NewFile()
			sheet := f.GetSheetName(0)
			f.SetCellValue(sheet, "A1", "sample_code_cust")
			f.SetCellValue(sheet, "B1", "sample_model")
			f.SetCellValue(sheet, "C1", "total_sample")
			f.SetCellValue(sheet, "D1", "test_service_ids")
			f.SetCellValue(sheet, "E1", "age")
			f.SetCellValue(sheet, "F1", "production_date")

			f.SetCellValue(sheet, "A2", "S-001")
			f.SetCellValue(sheet, "B2", "Serum")
			f.SetCellValue(sheet, "C2", "2")
			f.SetCellValue(sheet, "D2", "1,2")
			f.SetCellValue(sheet, "E2", "1.5")
			f.SetCellValue(sheet, "F2", "2026-05-19")

			buf := new(bytes.Buffer)
			err := f.Write(buf)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())

			samples, err := ParseSamplesFromTemplateExcel(bytes.NewReader(buf.Bytes()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(samples).To(gomega.HaveLen(1))
			gomega.Expect(samples[0].SampleCodeCust).To(gomega.Equal("S-001"))
			gomega.Expect(samples[0].SampleModel).To(gomega.Equal("Serum"))
			gomega.Expect(samples[0].TotalSample).To(gomega.Equal(int64(2)))
			gomega.Expect(samples[0].Age).To(gomega.Equal(1.5))
			gomega.Expect(samples[0].Tests).To(gomega.HaveLen(2))
			gomega.Expect(samples[0].Tests[0].TestServiceID).To(gomega.Equal(uint(1)))
			gomega.Expect(samples[0].Tests[1].TestServiceID).To(gomega.Equal(uint(2)))
		})

		ginkgo.It("parses date fields in template display format", func() {
			f := excelize.NewFile()
			sheet := f.GetSheetName(0)
			f.SetCellValue(sheet, "A1", "sample_code_cust")
			f.SetCellValue(sheet, "B1", "sample_model")
			f.SetCellValue(sheet, "C1", "total_sample")
			f.SetCellValue(sheet, "D1", "test_service_ids")
			f.SetCellValue(sheet, "E1", "production_date")
			f.SetCellValue(sheet, "F1", "expired_date")

			f.SetCellValue(sheet, "A2", "S-003")
			f.SetCellValue(sheet, "B2", "Serum")
			f.SetCellValue(sheet, "C2", "1")
			f.SetCellValue(sheet, "D2", "1")
			f.SetCellValue(sheet, "E2", "01/05/2026")
			f.SetCellValue(sheet, "F2", "03/05/2026")

			buf := new(bytes.Buffer)
			err := f.Write(buf)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())

			samples, err := ParseSamplesFromTemplateExcel(bytes.NewReader(buf.Bytes()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(samples).To(gomega.HaveLen(1))
			gomega.Expect(samples[0].ProductionDate).To(gomega.Equal("01/05/2026"))
			gomega.Expect(samples[0].ExpiredDate).To(gomega.Equal("03/05/2026"))
		})

		ginkgo.It("parses templates with flexible headers and a title row", func() {
			f := excelize.NewFile()
			sheet := f.GetSheetName(0)
			f.SetCellValue(sheet, "A1", "Customer Sample Bulk Template")
			f.SetCellValue(sheet, "A2", "Kode Sampel")
			f.SetCellValue(sheet, "B2", "Model Sampel")
			f.SetCellValue(sheet, "C2", "Specimen Group")
			f.SetCellValue(sheet, "D2", "Specimen")
			f.SetCellValue(sheet, "E2", "Hewan / Species")
			f.SetCellValue(sheet, "F2", "Batch")
			f.SetCellValue(sheet, "G2", "Pengawet")
			f.SetCellValue(sheet, "H2", "Kemasan")
			f.SetCellValue(sheet, "I2", "Tanggal Produksi")
			f.SetCellValue(sheet, "J2", "Volume")
			f.SetCellValue(sheet, "K2", "Tanggal Kadaluarsa")
			f.SetCellValue(sheet, "L2", "Jenis Kelamin")
			f.SetCellValue(sheet, "M2", "Umur")
			f.SetCellValue(sheet, "N2", "Unit Umur")
			f.SetCellValue(sheet, "O2", "Pemilik Hewan")
			f.SetCellValue(sheet, "P2", "Jenis Uji")
			f.SetCellValue(sheet, "Q2", "Jenis Lokasi")
			f.SetCellValue(sheet, "R2", "Lokasi Sampel")
			f.SetCellValue(sheet, "S2", "Telah Divaksin")
			f.SetCellValue(sheet, "A3", "S-002")
			f.SetCellValue(sheet, "B3", "Serum")
			f.SetCellValue(sheet, "C3", "Darah")
			f.SetCellValue(sheet, "D3", "Serum")
			f.SetCellValue(sheet, "E3", "Ayam")
			f.SetCellValue(sheet, "F3", "BATCH-01")
			f.SetCellValue(sheet, "G3", "None")
			f.SetCellValue(sheet, "H3", "Tube")
			f.SetCellValue(sheet, "I3", "2026-05-01")
			f.SetCellValue(sheet, "J3", "5 ml")
			f.SetCellValue(sheet, "K3", "2026-05-03")
			f.SetCellValue(sheet, "L3", "Jantan")
			f.SetCellValue(sheet, "M3", "1")
			f.SetCellValue(sheet, "N3", "Hari")
			f.SetCellValue(sheet, "O3", "PT Contoh")
			f.SetCellValue(sheet, "P3", "Diagnostik")
			f.SetCellValue(sheet, "Q3", "Kandang")
			f.SetCellValue(sheet, "R3", "Bandung")
			f.SetCellValue(sheet, "S3", "Ya")

			buf := new(bytes.Buffer)
			err := f.Write(buf)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())

			samples, err := ParseSamplesFromTemplateExcel(bytes.NewReader(buf.Bytes()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(samples).To(gomega.HaveLen(1))
			gomega.Expect(samples[0].SampleCodeCust).To(gomega.Equal("S-002"))
			gomega.Expect(samples[0].SampleModel).To(gomega.Equal("Serum"))
			gomega.Expect(samples[0].SpecimenGroup).To(gomega.Equal("Darah"))
			gomega.Expect(samples[0].SpecimenType).To(gomega.Equal("Serum"))
			gomega.Expect(samples[0].Species).To(gomega.Equal("Ayam"))
			gomega.Expect(samples[0].TotalSample).To(gomega.Equal(int64(1)))
			gomega.Expect(samples[0].Tests).To(gomega.BeNil())
		})

		ginkgo.It("returns error when required headers are missing", func() {
			f := excelize.NewFile()
			sheet := f.GetSheetName(0)
			f.SetCellValue(sheet, "A1", "Kode Sampel")
			f.SetCellValue(sheet, "A2", "S-001")

			buf := new(bytes.Buffer)
			err := f.Write(buf)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())

			_, err = ParseSamplesFromTemplateExcel(bytes.NewReader(buf.Bytes()))
			gomega.Expect(err).To(gomega.HaveOccurred())
			gomega.Expect(err.Error()).To(gomega.ContainSubstring("missing required column"))
		})
	})

	ginkgo.Describe("Pagination Queries", func() {
		ginkgo.It("GetByUserPaginated should return total count and paginated submissions", func() {
			user := &models.User{
				Email:    "pagination-user@example.com",
				FullName: "Pagination User",
				Phone:    "081234567890",
				Role:     "customer",
			}
			err := db.DB.Create(user).Error
			gomega.Expect(err).NotTo(gomega.HaveOccurred())

			for i := 1; i <= 5; i++ {
				submission := &models.Submission{
					UserID:        user.ID,
					NoTicket:      fmt.Sprintf("TKT-PAG-%03d", i),
					TypeService:   "Blood Test",
					PurposeOfTest: "Diagnosis",
					SamplesCount:  1,
					ProcessStatus: "pending_verification",
				}
				err := db.DB.Create(submission).Error
				gomega.Expect(err).NotTo(gomega.HaveOccurred())
			}

			service := NewSubmissionService()
			items, total, err := service.GetByUserPaginated(user.ID, 2, 2)
			gomega.Expect(err).NotTo(gomega.HaveOccurred())
			gomega.Expect(total).To(gomega.Equal(int64(5)))
			gomega.Expect(items).To(gomega.HaveLen(2))
			gomega.Expect(items[0].NoTicket).To(gomega.Equal("TKT-PAG-003"))
			gomega.Expect(items[1].NoTicket).To(gomega.Equal("TKT-PAG-002"))
		})

		ginkgo.It("GetAllPaginated should return total count and paginated submissions", func() {
			user := &models.User{
				Email:    "admin-pagination@example.com",
				FullName: "Admin Pagination",
				Phone:    "081234567891",
				Role:     "customer",
			}
			err := db.DB.Create(user).Error
			gomega.Expect(err).NotTo(gomega.HaveOccurred())

			customer := &models.Customer{
				UserID:       user.ID,
				MembershipNo: "MEM-PAG-001",
				Province:     "Lampung",
				City:         "Bandar Lampung",
			}
			err = db.DB.Create(customer).Error
			gomega.Expect(err).NotTo(gomega.HaveOccurred())

			for i := 1; i <= 4; i++ {
				submission := &models.Submission{
					UserID:        user.ID,
					NoTicket:      fmt.Sprintf("TKT-ALL-%03d", i),
					TypeService:   "Blood Test",
					PurposeOfTest: "Screening",
					SamplesCount:  1,
					ProcessStatus: "done",
				}
				err := db.DB.Create(submission).Error
				gomega.Expect(err).NotTo(gomega.HaveOccurred())
			}

			service := NewSubmissionService()
			items, total, err := service.GetAllPaginated(1, 3)
			gomega.Expect(err).NotTo(gomega.HaveOccurred())
			gomega.Expect(total).To(gomega.Equal(int64(4)))
			gomega.Expect(items).To(gomega.HaveLen(3))
			gomega.Expect(items[0].NoTicket).To(gomega.Equal("TKT-ALL-004"))
			gomega.Expect(items[1].NoTicket).To(gomega.Equal("TKT-ALL-003"))
			gomega.Expect(items[2].NoTicket).To(gomega.Equal("TKT-ALL-002"))
		})
	})

	ginkgo.Describe("Partial Update Scenarios", func() {
		ginkgo.It("should update specific fields without affecting others", func() {
			// Arrange: Create an initial submission
			initialSubmission := &models.Submission{
				UserID:        1,
				NoTicket:      "TCK-PARTIAL-1",
				TypeService:   "initial-service",
				PurposeOfTest: "initial-purpose",
				SampleTaker:   "initial-taker",
				Notes:         "initial-notes",
				SamplesCount:  1,
				ProcessStatus: "pending_verification",
			}
			gomega.Expect(db.DB.Create(initialSubmission).Error).ToNot(gomega.HaveOccurred())

			// Act: Update only the 'Notes' field
			updateData := map[string]interface{}{
				"Notes": "updated-notes",
			}
			err := UpdateSubmission(initialSubmission.ID, updateData)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())

			// Assert: Check if the submission was updated correctly
			var updatedSubmission models.Submission
			gomega.Expect(db.DB.First(&updatedSubmission, initialSubmission.ID).Error).ToNot(gomega.HaveOccurred())

			// Check that specified fields are updated
			gomega.Expect(updatedSubmission.Notes).To(gomega.Equal("updated-notes"))

			// Check that other fields are not affected
			gomega.Expect(updatedSubmission.TypeService).To(gomega.Equal(initialSubmission.TypeService))
			gomega.Expect(updatedSubmission.PurposeOfTest).To(gomega.Equal(initialSubmission.PurposeOfTest))
			gomega.Expect(updatedSubmission.SampleTaker).To(gomega.Equal(initialSubmission.SampleTaker))
			gomega.Expect(updatedSubmission.UserID).To(gomega.Equal(initialSubmission.UserID))
			gomega.Expect(updatedSubmission.ProcessStatus).To(gomega.Equal(initialSubmission.ProcessStatus))
		})
	})

	ginkgo.Describe("ExportSubmissionsExcel", func() {
		ginkgo.It("omits removed submission and sample fields from the downloaded workbook", func() {
			manufacturedDate := time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC)
			expiryDate := time.Date(2027, 1, 2, 0, 0, 0, 0, time.UTC)
			submission := models.Submission{
				UserID:        21,
				NoTicket:      "TCK-export-fields",
				TypeService:   "regular",
				PurposeOfTest: "diagnosis",
				AgendaNo:      "REMOVE-AGENDA",
				CustLetterNo:  "REMOVE-LETTER",
				SamplesCount:  1,
				ProcessStatus: "pending_verification",
			}
			gomega.Expect(db.DB.Create(&submission).Error).ToNot(gomega.HaveOccurred())
			sample := models.Sample{
				SubmissionID:   submission.ID,
				SampleCodeCust: "SAMPLE-EXPORT",
				SampleModel:    "Serum",
				ProductionDate: &manufacturedDate,
				ExpiredDate:    &expiryDate,
				Sex:            "Jantan",
				Age:            2,
				UnitAge:        "tahun",
				Owner:          "Pemilik Sampel",
				TestType:       "Diagnostik",
				LocationType:   "Kandang",
				LocationSmpl:   "Bandung",
				IsVaccinated:   "Ya",
				Volume:         "5 ml",
				Condition:      "Baik",
				TotalSample:    1,
			}
			gomega.Expect(db.DB.Create(&sample).Error).ToNot(gomega.HaveOccurred())

			buf, err := ExportSubmissionsExcel(dto.ExportSubmissionRequest{
				SubmissionIDs: []uint{submission.ID},
			}, "test")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			workbook, err := excelize.OpenReader(bytes.NewReader(buf.Bytes()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())

			// Every worksheet part must be strictly well-formed XML, otherwise
			// Excel reports the downloaded file as corrupt.
			archive, err := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			for _, entry := range archive.File {
				if !strings.HasPrefix(entry.Name, "xl/worksheets/") || !strings.HasSuffix(entry.Name, ".xml") {
					continue
				}
				part, err := entry.Open()
				gomega.Expect(err).ToNot(gomega.HaveOccurred())
				strict := xml.NewDecoder(part)
				for {
					_, tokenErr := strict.Token()
					if tokenErr == io.EOF {
						break
					}
					gomega.Expect(tokenErr).ToNot(gomega.HaveOccurred(), entry.Name)
				}
				_ = part.Close()
			}

			validations, err := workbook.GetDataValidations("samplesmaster")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(validations).To(gomega.HaveLen(11))
			formulas := map[string]string{}
			for _, validation := range validations {
				formulas[validation.Sqref] = validation.Formula1
			}
			gomega.Expect(formulas["O2:O5"]).To(gomega.Equal("locations_list"))
			gomega.Expect(formulas["P2:P5"]).To(gomega.Equal(`"Ya,Tidak"`))
			gomega.Expect(formulas["D2:D5"]).To(gomega.ContainSubstring("Z2<>"))
			gomega.Expect(formulas["E2:E5"]).To(gomega.ContainSubstring("AA2<>"))

			headerWidth, err := workbook.GetColWidth("samplesmaster", "A")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(headerWidth).To(gomega.Equal(14.0))
			headerStyle, err := workbook.GetCellStyle("samplesmaster", "A1")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(headerStyle).To(gomega.Equal(1))
			specimenVisible, err := workbook.GetSheetVisible("specimens")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(specimenVisible).To(gomega.BeFalse())

			sheetList := workbook.GetSheetList()
			gomega.Expect(sheetList).To(gomega.ContainElement("samplesmaster"))
			gomega.Expect(sheetList).ToNot(gomega.ContainElement("jenis_uji"))
			sampleRows, err := workbook.GetRows("samplesmaster")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(sampleRows).To(gomega.HaveLen(2))
			gomega.Expect(sampleRows[0]).ToNot(gomega.ContainElement("Jenis Uji"))
			gomega.Expect(sampleRows[1][0]).To(gomega.Equal("SAMPLE-EXPORT"))
			gomega.Expect(sampleRows[1][1]).To(gomega.Equal(""))
			gomega.Expect(sampleRows[1][8]).To(gomega.Equal(""))
			gomega.Expect(sampleRows[1][9]).To(gomega.Equal(""))
			gomega.Expect(sampleRows[1][10]).To(gomega.Equal("Jantan"))
			gomega.Expect(sampleRows[1][11]).To(gomega.Equal("2"))
			gomega.Expect(sampleRows[1][12]).To(gomega.Equal("tahun"))
			gomega.Expect(sampleRows[1][13]).To(gomega.Equal("Pemilik Sampel"))
			gomega.Expect(sampleRows[1][14]).To(gomega.Equal("Bandung"))
			gomega.Expect(sampleRows[1][15]).To(gomega.Equal("Ya"))
		})

		ginkgo.It("keeps helper rows and dropdown ranges aligned for every exported sample", func() {
			submission := models.Submission{
				UserID:        22,
				NoTicket:      "TCK-export-dropdown",
				TypeService:   "regular",
				PurposeOfTest: "diagnosis",
				SamplesCount:  6,
				ProcessStatus: "pending_verification",
			}
			gomega.Expect(db.DB.Create(&submission).Error).ToNot(gomega.HaveOccurred())
			for i := 1; i <= 6; i++ {
				sample := models.Sample{
					SubmissionID:   submission.ID,
					SampleCodeCust: fmt.Sprintf("SAMPLE-DD-%d", i),
					SpecimenGroup:  "Hewan/Manusia",
					SpecimenType:   "Darah",
					Species:        "Sapi",
					TotalSample:    1,
				}
				if i == 2 {
					sample.SpecimenGroup = "Produk asal hewan"
					sample.Species = "Ayam"
				}
				gomega.Expect(db.DB.Create(&sample).Error).ToNot(gomega.HaveOccurred())
			}

			buf, err := ExportSubmissionsExcel(dto.ExportSubmissionRequest{
				SubmissionIDs: []uint{submission.ID},
			}, "test")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			workbook, err := excelize.OpenReader(bytes.NewReader(buf.Bytes()))
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			defer workbook.Close()

			sampleRows, err := workbook.GetRows("samplesmaster")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(sampleRows).To(gomega.HaveLen(7))
			gomega.Expect(sampleRows[1][2]).To(gomega.Equal("Hewan/Manusia"))
			gomega.Expect(sampleRows[1][4]).To(gomega.Equal("Sapi"))
			gomega.Expect(sampleRows[2][2]).To(gomega.Equal("Produk asal hewan"))
			gomega.Expect(sampleRows[2][4]).To(gomega.Equal("Ayam"))
			gomega.Expect(sampleRows[6][4]).To(gomega.Equal("Sapi"))

			for row := 2; row <= 7; row++ {
				groupFormula, err := workbook.GetCellFormula("samplesmaster", fmt.Sprintf("Z%d", row))
				gomega.Expect(err).ToNot(gomega.HaveOccurred())
				gomega.Expect(groupFormula).To(gomega.ContainSubstring(fmt.Sprintf("C%d<>", row)))
				kingdomFormula, err := workbook.GetCellFormula("samplesmaster", fmt.Sprintf("AA%d", row))
				gomega.Expect(err).ToNot(gomega.HaveOccurred())
				gomega.Expect(kingdomFormula).To(gomega.ContainSubstring(fmt.Sprintf("C%d<>", row)))
			}

			validations, err := workbook.GetDataValidations("samplesmaster")
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			formulas := map[string]string{}
			for _, validation := range validations {
				formulas[validation.Sqref] = validation.Formula1
			}
			gomega.Expect(formulas["D2:D7"]).To(gomega.ContainSubstring("Z2<>"))
			gomega.Expect(formulas["E2:E7"]).To(gomega.ContainSubstring("AA2<>"))
		})
	})

	ginkgo.Describe("SubmissionDraft", func() {
		ginkgo.It("upserts and deletes a draft scoped to the customer", func() {
			service := NewSubmissionService()
			first, err := service.SaveDraft(22, `{"step":1}`)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())

			updated, err := service.SaveDraft(22, `{"step":2}`)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(updated.ID).To(gomega.Equal(first.ID))
			gomega.Expect(updated.Payload).To(gomega.Equal(`{"step":2}`))

			other, err := service.SaveDraft(23, `{"step":3}`)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(other.ID).ToNot(gomega.Equal(updated.ID))

			gomega.Expect(service.DeleteDraft(22)).To(gomega.Succeed())
			_, err = service.GetDraft(22)
			gomega.Expect(err).To(gomega.MatchError(gorm.ErrRecordNotFound))
			remaining, err := service.GetDraft(23)
			gomega.Expect(err).ToNot(gomega.HaveOccurred())
			gomega.Expect(remaining.Payload).To(gomega.Equal(`{"step":3}`))
		})
	})
})
